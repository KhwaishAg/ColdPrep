import path from 'node:path';

/**
 * Where the signed-in session is kept between the setup project and the specs
 * that depend on it.
 *
 * Built from `process.cwd()` rather than `import.meta.dirname`: Playwright
 * loads its config as CommonJS, where `import.meta` does not exist.
 */
export const STORAGE_STATE = path.join(process.cwd(), 'e2e', '.auth', 'student.json');
