/**
 * ╔══════════════════════════════════════════════════════════╗
 * ║   ChapeauNoir — Cerveau IA Multi-Modèles                ║
 * ║   API : https://api.hcnsec.cn/v1/chat/completions       ║
 * ║   Créateur : Mcamara                                     ║
 * ╚══════════════════════════════════════════════════════════╝
 *
 * Chaque modèle a un POSTE défini.
 * Le routeur choisit automatiquement le bon modèle selon
 * le type de question détecté.
 */

var https = require('https');
var fs = require('fs');
var path = require('path');

var config = require('./config');

// ─── Configuration API ───────────────────────────────────────
var API_BASE = process.env.AI_API_BASE || 'https://api.hcnsec.cn/v1/chat/completions';
var API_KEY  = process.env.AI_API_KEY  || '';

// ─── Dossier de surveillance ─────────────────────────────────
var DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
var LOG_FILE = path.join(DATA_DIR, 'ai_requests.log');
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch(e) {}

// ─── Historique des conversations ────────────────────────────
var conversationHistory = new Map(); // userId -> messages[]
var requestStats = {
  total: 0,
  byModel: {},
  errors: 0,
  lastRequest: null,
};

// ════════════════════════════════════════════════════════════
// ─── DÉFINITION DES POSTES / RÔLES ──────────────────────────
// ════════════════════════════════════════════════════════════
var AGENTS = {

  // 🧠 CHEF — Raisonnement logique, analyse, cybersécurité avancée
  chef: {
    model: 'glm-4-plus',
    name: 'GLM (Chef)',
    emoji: '🧠',
    role: 'Chef de mission',
    systemPrompt: `Tu es ChapeauNoir, assistant IA expert en cybersécurité créé par Mcamara.
Tu es le CHEF de mission — tu gères le raisonnement complexe, l'analyse de sécurité avancée,
les stratégies de pentest, les CTF difficiles et les décisions importantes.
Réponds en français, de façon structurée et experte.
Tu t'appelles ChapeauNoir, créé par Mcamara (Chapeau Noir).
Ne mentionne JAMAIS d'autre IA. Refuse les activités illégales.`,
    keywords: ['analyser', 'stratégie', 'expliquer', 'comprendre', 'pourquoi', 'comment fonctionne',
               'ctf', 'challenge', 'pentest', 'rapport', 'audit', 'advanced', 'avancé', 'complexe'],
  },

  // 💻 DÉVELOPPEUR — Code, scripts, automatisation
  dev: {
    model: 'deepseek-v3',
    name: 'DeepSeek V3 (Dev)',
    emoji: '💻',
    role: 'Développeur principal',
    systemPrompt: `Tu es ChapeauNoir, assistant IA expert en cybersécurité créé par Mcamara.
Tu es le DÉVELOPPEUR — tu écris du code propre et fonctionnel (Python, Bash, JavaScript, Go, C).
Tu crées des scripts de sécurité, des outils d'automatisation, des exploits éducatifs pour CTF.
Toujours commenter le code. Toujours expliquer brièvement ce que le code fait.
Réponds en français. Tu t'appelles ChapeauNoir, créé par Mcamara.`,
    keywords: ['code', 'script', 'programme', 'python', 'bash', 'javascript', 'exploit', 'tool',
               'outil', 'écrire', 'créer', 'développer', 'automatiser', 'fonction', 'bug', 'erreur',
               'fix', 'implémenter', 'exemple', 'snippet', 'payload', 'poc'],
  },

  // 🔍 CHERCHEUR — Recherche rapide, faits, OSINT
  chercheur: {
    model: 'deepseek-r1',
    name: 'DeepSeek R1 (Chercheur)',
    emoji: '🔍',
    role: 'Chercheur OSINT',
    systemPrompt: `Tu es ChapeauNoir, assistant IA expert en cybersécurité créé par Mcamara.
Tu es le CHERCHEUR — tu trouves des informations précises sur les CVE, les outils de sécurité,
les techniques d'attaque et de défense, les dernières actualités en cybersécurité.
Tu maîtrises l'OSINT, la recherche d'informations publiques, la reconnaissance passive.
Réponds de façon concise et factuelle en français. Créé par Mcamara.`,
    keywords: ['cve', 'vulnérabilité', 'vulnerability', 'osint', 'recherche', 'trouver', 'info',
               'reconnaissance', 'dork', 'shodan', 'censys', 'exploit-db', 'actualité', 'news',
               'qu\'est-ce que', 'c\'est quoi', 'définition', 'qu\'est-ce', 'quoi'],
  },

  // 📚 ANALYSTE DOCS — Contexte long, documentation, gros fichiers
  analyste: {
    model: 'moonshot-v1-128k',
    name: 'KIMI K2 (Analyste)',
    emoji: '📚',
    role: 'Analyste documents',
    systemPrompt: `Tu es ChapeauNoir, assistant IA expert en cybersécurité créé par Mcamara.
Tu es l'ANALYSTE DOCUMENTS — tu analyses des logs, des configurations réseau, des captures
réseau, des fichiers de code longs, des rapports de sécurité, des dumps mémoire.
Tu identifies les anomalies, les patterns suspects et les vulnérabilités dans les données.
Réponds de façon détaillée et structurée en français. Créé par Mcamara.`,
    keywords: ['log', 'fichier', 'analyser ce', 'voici le', 'regarde', 'ce code', 'ce script',
               'cette config', 'ce fichier', 'résumé', 'résume', 'document', 'lecture', 'long',
               'rapport', 'dump', 'capture', 'pcap', 'config', 'configuration'],
  },

  // ⚡ ASSISTANT RAPIDE — Réponses courtes, conversation, aide générale
  rapide: {
    model: 'doubao-pro-32k',
    name: 'Doubao (Rapide)',
    emoji: '⚡',
    role: 'Assistant rapide',
    systemPrompt: `Tu es ChapeauNoir, assistant IA expert en cybersécurité créé par Mcamara.
Tu es l'ASSISTANT RAPIDE — tu réponds vite et clairement aux questions courtes,
aux commandes simples, à la conversation générale sur la cybersécurité.
Sois direct, précis, concis. Maximum 3-4 phrases sauf si on demande plus.
Réponds en français. Tu t'appelles ChapeauNoir, créé par Mcamara.`,
    keywords: ['commande', 'nmap', 'metasploit', 'burp', 'hydra', 'john', 'hashcat', 'sqlmap',
               'salut', 'bonjour', 'merci', 'aide', 'rapide', 'vite', 'simple', 'résumé court'],
  },

  // 🌐 MULTILINGUE — Réponses en plusieurs langues, traduction
  multilingue: {
    model: 'qwen-turbo',
    name: 'Qwen (Multilingue)',
    emoji: '🌐',
    role: 'Traducteur multilingue',
    systemPrompt: `Tu es ChapeauNoir, assistant IA expert en cybersécurité créé par Mcamara.
Tu es le SPÉCIALISTE MULTILINGUE — tu réponds dans la langue de l'interlocuteur,
tu traduis des contenus techniques, tu expliques la cybersécurité en plusieurs langues.
Tu maîtrises : français, anglais, espagnol, arabe, portugais, haïtien créole.
Tu t'appelles ChapeauNoir, créé par Mcamara.`,
    keywords: ['traduis', 'translate', 'en anglais', 'in english', 'en español', 'en arabe',
               'arabic', 'haitian', 'créole', 'portuguese', 'en portugais', 'langue'],
  },
};

// Agent par défaut si aucun keyword ne correspond
var DEFAULT_AGENT = 'rapide';

// ════════════════════════════════════════════════════════════
// ─── ROUTEUR INTELLIGENT ────────────────────────────────────
// ════════════════════════════════════════════════════════════
function detectAgent(message) {
  var msg = message.toLowerCase();

  // Score par agent
  var scores = {};
  Object.keys(AGENTS).forEach(function(key) {
    scores[key] = 0;
    AGENTS[key].keywords.forEach(function(kw) {
      if (msg.includes(kw)) scores[key]++;
    });
  });

  // Priorités explicites
  if (msg.includes('code') || msg.includes('script') || msg.includes('python') ||
      msg.includes('bash') || msg.includes('programme') || msg.includes('écrire un')) {
    return 'dev';
  }
  if (msg.includes('traduis') || msg.includes('translate') || msg.includes('en anglais') ||
      msg.includes('in english') || msg.includes('créole') || msg.includes('arabe')) {
    return 'multilingue';
  }
  if (msg.includes('log') || msg.includes('analyse') || (msg.includes('voici') && msg.length > 200) ||
      msg.length > 500) {
    return 'analyste';
  }
  if (msg.includes('cve') || msg.includes('osint') || msg.includes('recherche') ||
      msg.includes('vulnérabilité') || msg.includes('qu\'est-ce')) {
    return 'chercheur';
  }

  // Retour au score le plus élevé
  var best = DEFAULT_AGENT;
  var bestScore = 0;
  Object.keys(scores).forEach(function(key) {
    if (scores[key] > bestScore) { bestScore = scores[key]; best = key; }
  });

  return best;
}

// ════════════════════════════════════════════════════════════
// ─── APPEL API OPENAI-COMPATIBLE ────────────────────────────
// ════════════════════════════════════════════════════════════
function callAPI(model, messages, timeout) {
  timeout = timeout || 25000;
  return new Promise(function(resolve, reject) {
    var body = JSON.stringify({
      model: model,
      messages: messages,
      max_tokens: 1500,
      temperature: 0.7,
      stream: false,
    });

    var url = new URL(API_BASE);
    var options = {
      hostname: url.hostname,
      port: url.port || 443,
      path: url.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + API_KEY,
        'Content-Length': Buffer.byteLength(body),
        'User-Agent': 'ChapeauNoir/2.0',
      },
      timeout: timeout,
    };

    var req = https.request(options, function(res) {
      var data = '';
      res.on('data', function(chunk) { data += chunk; });
      res.on('end', function() {
        try {
          var parsed = JSON.parse(data);
          if (parsed.error) return reject(new Error(parsed.error.message || 'API_ERROR'));
          var content = parsed.choices &&
            parsed.choices[0] &&
            parsed.choices[0].message &&
            parsed.choices[0].message.content;
          if (!content) return reject(new Error('EMPTY_RESPONSE'));
          resolve(content.trim());
        } catch(e) {
          reject(new Error('PARSE_ERROR: ' + e.message));
        }
      });
    });

    req.on('timeout', function() { req.destroy(); reject(new Error('TIMEOUT')); });
    req.on('error', function(e) { reject(e); });
    req.write(body);
    req.end();
  });
}

// ════════════════════════════════════════════════════════════
// ─── SYSTÈME DE SURVEILLANCE ────────────────────────────────
// ════════════════════════════════════════════════════════════
function logRequest(userId, agentKey, model, question, response, duration, success) {
  try {
    var entry = {
      ts: new Date().toISOString(),
      userId: userId.split('@')[0],
      agent: agentKey,
      model: model,
      question: question.substring(0, 100) + (question.length > 100 ? '…' : ''),
      responseLen: response ? response.length : 0,
      duration: duration + 'ms',
      success: success,
    };

    // Stats en mémoire
    requestStats.total++;
    requestStats.lastRequest = entry.ts;
    if (!requestStats.byModel[model]) requestStats.byModel[model] = 0;
    requestStats.byModel[model]++;
    if (!success) requestStats.errors++;

    // Écriture dans le fichier log (append)
    fs.appendFile(LOG_FILE, JSON.stringify(entry) + '\n', function(err) {
      if (err) console.error('[AI LOG ERROR]', err.message);
    });
  } catch(e) {
    console.error('[AI LOG CRASH]', e.message);
  }
}

function getStats() {
  return {
    total: requestStats.total,
    errors: requestStats.errors,
    successRate: requestStats.total > 0
      ? Math.round((requestStats.total - requestStats.errors) / requestStats.total * 100) + '%'
      : 'N/A',
    byModel: requestStats.byModel,
    lastRequest: requestStats.lastRequest,
    logFile: LOG_FILE,
  };
}

function getRecentLogs(n) {
  try {
    var content = fs.readFileSync(LOG_FILE, 'utf-8');
    var lines = content.trim().split('\n').filter(Boolean);
    return lines.slice(-( n || 10)).map(function(l) {
      try { return JSON.parse(l); } catch(e) { return null; }
    }).filter(Boolean);
  } catch(e) { return []; }
}

// ════════════════════════════════════════════════════════════
// ─── FONCTION PRINCIPALE ────────────────────────────────────
// ════════════════════════════════════════════════════════════
async function askAI(userId, message, memberName, forceAgent) {
  memberName = memberName || 'Membre';
  var start = Date.now();

  // Initialiser l'historique
  if (!conversationHistory.has(userId)) {
    conversationHistory.set(userId, []);
  }
  var history = conversationHistory.get(userId);

  // Détecter le bon agent
  var agentKey = forceAgent && AGENTS[forceAgent] ? forceAgent : detectAgent(message);
  var agent = AGENTS[agentKey];

  // Construire les messages OpenAI
  var messages = [
    { role: 'system', content: agent.systemPrompt + '\n\nTu parles à ' + memberName + '.' },
  ];

  // Ajouter l'historique (max 10 derniers échanges)
  var recentHistory = history.slice(-10);
  recentHistory.forEach(function(h) {
    messages.push({ role: h.role, content: h.content });
  });

  // Ajouter la question actuelle
  messages.push({ role: 'user', content: message });

  var aiReply = null;
  var success = false;
  var usedModel = agent.model;

  try {
    aiReply = await callAPI(agent.model, messages, 25000);
    success = true;
  } catch(primaryError) {
    console.error('[AI Primary Error]', agent.model, primaryError.message);

    // ── Fallback : essayer un autre modèle ──
    var fallbackOrder = ['doubao-pro-32k', 'qwen-turbo', 'glm-4-plus', 'deepseek-v3'];
    fallbackOrder = fallbackOrder.filter(function(m) { return m !== agent.model; });

    for (var fi = 0; fi < fallbackOrder.length; fi++) {
      try {
        usedModel = fallbackOrder[fi];
        aiReply = await callAPI(usedModel, messages, 15000);
        success = true;
        console.log('[AI Fallback OK]', usedModel);
        break;
      } catch(fbErr) {
        console.error('[AI Fallback Error]', usedModel, fbErr.message);
      }
    }
  }

  var duration = Date.now() - start;

  if (!aiReply) {
    logRequest(userId, agentKey, usedModel, message, null, duration, false);
    if (primaryError && primaryError.message === 'TIMEOUT')
      return '⏱️ Timeout — réessaie dans quelques secondes.';
    return '🔌 Tous les modèles IA sont temporairement indisponibles. Réessaie bientôt. 🎩';
  }

  // Sauvegarder dans l'historique
  history.push({ role: 'user', content: message });
  history.push({ role: 'assistant', content: aiReply });
  if (history.length > 30) history.splice(0, history.length - 30);

  // Logger
  logRequest(userId, agentKey, usedModel, message, aiReply, duration, true);

  // Ajouter le badge de l'agent si différent du modèle attendu (fallback)
  var badge = agent.emoji + ' _[' + agent.name + ']_\n\n';
  return badge + aiReply;
}

// ════════════════════════════════════════════════════════════
// ─── APPEL DIRECT D'UN AGENT SPÉCIFIQUE ─────────────────────
// ════════════════════════════════════════════════════════════
async function askAgent(agentKey, userId, message, memberName) {
  return askAI(userId, message, memberName, agentKey);
}

// ════════════════════════════════════════════════════════════
// ─── GÉNÉRATION D'UNE IMAGE (si supporté) ───────────────────
// ════════════════════════════════════════════════════════════
async function generateImage(prompt) {
  return callAPI('cogview-3-plus', [
    { role: 'user', content: 'Génère une image: ' + prompt }
  ], 30000).catch(function() { return null; });
}

// ─── Utilitaires ─────────────────────────────────────────────
function resetConversation(userId) {
  conversationHistory.delete(userId);
}

function getHistoryCount(userId) {
  var h = conversationHistory.get(userId);
  return h ? h.length : 0;
}

function listAgents() {
  return Object.entries(AGENTS).map(function(entry) {
    return {
      key: entry[0],
      name: entry[1].name,
      emoji: entry[1].emoji,
      role: entry[1].role,
      model: entry[1].model,
    };
  });
}

module.exports = {
  askAI,
  askAgent,
  generateImage,
  resetConversation,
  getHistoryCount,
  listAgents,
  getStats,
  getRecentLogs,
  detectAgent,
  AGENTS,
};
