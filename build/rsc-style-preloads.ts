import {getPluginApi} from '@vitejs/plugin-rsc';
import type {Plugin} from 'vite';

// RSC records imports before Vite extracts shared styles and removes the empty
// JS chunks. Reconcile only those style-only entries with the final client output.
export function rscStylePreloads(): Plugin {
  const styles = new Set<string>();
  return {
    name: 'mobiliza:rsc-style-preloads',
    apply: 'build',
    applyToEnvironment: environment => environment.name === 'client',
    generateBundle: {
      order: 'pre',
      handler(_options, bundle) {
        styles.clear();
        for (const chunk of Object.values(bundle)) {
          if (chunk.type === 'chunk' && chunk.moduleIds.length &&
              chunk.moduleIds.every(id => /\.css(?:\?|$)/.test(id))) {
            styles.add('/' + chunk.fileName);
          }
        }
      },
    },
    writeBundle: {
      order: 'post',
      handler(_options, bundle) {
        const manifest = getPluginApi(this.environment.config)?.manager.buildAssetsManifest;
        if (!manifest) throw new Error('Manifesto RSC indisponível para validar os arquivos do painel.');
        const emitted = new Set(Object.keys(bundle).map(name => '/' + name));
        const removed = new Set<string>();
        for (const deps of Object.values(manifest.clientReferenceDeps)) {
          deps.js = deps.js.filter(url => {
            if (typeof url !== 'string' || !url.startsWith('/_next/static/') || emitted.has(url)) return true;
            if (!styles.has(url) || !deps.css.length) throw new Error('JS ausente no build: ' + url);
            removed.add(url);
            return false;
          });
        }
        for (const deps of [...Object.values(manifest.clientReferenceDeps), ...Object.values(manifest.serverResources ?? {})]) {
          for (const href of deps.css) {
            if (typeof href === 'string' && href.startsWith('/_next/static/') && !emitted.has(href)) {
              throw new Error('CSS ausente no build: ' + href);
            }
          }
        }
        this.info('Preloads de estilos removidos do JavaScript: ' + removed.size);
      },
    },
  };
}
