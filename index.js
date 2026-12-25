require('dotenv').config();
const { startBot } = require('./src/bot');

process.on('unhandledRejection', function (e) {
  console.error('Erreur ignorée :', e);
});

console.log(`
╔══════════════════════════════════════╗
║   🎩  ChapeauNoir WhatsApp Bot       ║
║   👨‍💻  by Mcamara                     ║
║   🔐  Hacking Ethique Assistant      ║
╚══════════════════════════════════════╝
`);

startBot().catch(function(err) {
  console.error('Erreur fatale:', err);
  process.exit(1);
});
