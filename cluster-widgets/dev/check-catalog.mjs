import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createThemeCatalog } from './theme-catalog.mjs';

const clusterWidgetsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const themes = createThemeCatalog(clusterWidgetsRoot);
const requiredFolders = [
  'source/v1.0/default',
  'source/v1.0/minimalist',
  'source/v1.0/ApexGT',
  'source/v1.0/G20',
  'source/v1.0/VectorGT',
  'source/v1.0/RR',
  'Themes/SportRed',
  'Themes/SportRedLite',
];

const missingFolders = requiredFolders.filter(
  (requiredFolder) => !themes.some((theme) => theme.folder === requiredFolder),
);

// These themes navigate by themselves and read canonical keys only.
const wrongIntegration = ['source/v1.0/ApexGT', 'source/v1.0/G20', 'source/v1.0/VectorGT', 'source/v1.0/RR'].filter((folder) => {
  const theme = themes.find((candidate) => candidate.folder === folder);
  return theme?.keyboard !== 'none' || theme?.telemetry !== 'injected';
});

if (missingFolders.length > 0 || wrongIntegration.length > 0) {
  console.error(`Catálogo inválido. Pastas ausentes: ${missingFolders.join(', ')}`);
  if (wrongIntegration.length > 0) {
    console.error(`Devem usar telemetria injetada sem navegação duplicada no Theme Lab: ${wrongIntegration.join(', ')}`);
  }
  process.exitCode = 1;
} else {
  console.log(`Catálogo válido: ${themes.length} temas encontrados.`);
  for (const theme of themes) {
    console.log(`- ${theme.label} ${theme.version} [${theme.kind}] -> ${theme.folder}`);
  }
}
