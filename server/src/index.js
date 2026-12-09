import app from './app.js';
import { startScheduler } from './lib/scheduler.js';

// Serveur local / hébergement classique (Render, Railway…). Sur Vercel, c'est api/index.js qui sert l'app.
const port = Number(process.env.PORT) || 4000;
app.listen(port, () => console.log(`Clubly API → http://localhost:${port}`));
if (process.env.DISABLE_SCHEDULER !== '1') startScheduler();
