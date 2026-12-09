// Données de démo en local : npm run seed --prefix server  (⚠️ vide les tables Clubly)
import 'dotenv/config';
import { pool } from './db.js';
import { seedDemo } from './seedDemo.js';

seedDemo()
  .then((r) => {
    console.log(`\n✔ Données de démo prêtes  (mot de passe pour tous : ${r.password})\n`);
    console.log('  Président (bureau)   president@clubly.test');
    console.log('  Entraîneur U13       coach@clubly.test');
    console.log('  Parent de Yanis      parent@clubly.test');
    console.log('  Parent de Léo        parent2@clubly.test');
    console.log('  Nouveau parent       nouveau@clubly.test (demande en attente)');
    console.log('  Nouveau joueur       joueur@clubly.test  (demande en attente)');
    console.log('  Admin Clubly         admin@clubly.test   → /admin\n');
    console.log('  Code du club : ASO931\n');
  })
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => pool.end());
