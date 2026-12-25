import 'reflect-metadata';
import database from '../database/data-source.js';
import { bootstrapSuperAdmin } from './admin-bootstrap.js';

const email = process.argv[2];
if (!email || process.argv.length !== 3) {
  console.error('Utilisation : npm run admin:bootstrap -- adresse-email');
  process.exitCode = 1;
} else {
  try {
    await database.initialize();
    await bootstrapSuperAdmin(database, email);
    console.log('Premier super administrateur créé.');
  } catch (error) {
    const message =
      error instanceof Error &&
      (error.message === 'Un super administrateur existe déjà.' ||
        error.message === 'Le compte cible doit être actif et avoir vérifié son email.')
        ? error.message
        : 'La création du super administrateur a échoué.';
    console.error(message);
    process.exitCode = 1;
  } finally {
    if (database.isInitialized) await database.destroy();
  }
}
