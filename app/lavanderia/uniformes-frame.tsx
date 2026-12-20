'use client';

import {useEffect, useRef, type SyntheticEvent} from 'react';
import '../operations-console.css';

const views = {
  entrada: {path: 'entrada', title: 'Controle de Uniformes', camera: true},
  viagens: {path: 'viagens', title: 'Viagens da Lavanderia', camera: true},
  motorista: {path: 'motorista/entrada', title: 'Painel do motorista', camera: true},
  postagem: {path: 'postagem/entrada', title: 'Postagem e recebimento de uniformes', camera: true},
};

export default function UniformesFrame({view = 'entrada', fragment = ''}: {view?: keyof typeof views; fragment?: string}) {
  const {path, title, camera} = views[view];
  const observer = useRef<ResizeObserver | null>(null);
  const themeObserver = useRef<MutationObserver | null>(null);
  useEffect(() => () => {
    observer.current?.disconnect();
    themeObserver.current?.disconnect();
  }, []);

  function fitToContents(event: SyntheticEvent<HTMLIFrameElement>) {
    observer.current?.disconnect();
    themeObserver.current?.disconnect();
    const frame = event.currentTarget;
    const doc = frame.contentDocument;
    if (!doc?.body) return;
    const content = doc.body;

    // Only the same-origin HTML app follows the panel theme. Leave PDFs alone.
    if (doc.contentType === 'text/html') {
      const root = doc.documentElement;
      root.dataset.mobilizaFrame = '';
      const syncTheme = () => {
        root.dataset.theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
      };
      syncTheme();
      themeObserver.current = new MutationObserver(syncTheme);
      themeObserver.current.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
      if (!doc.querySelector('link[data-mobiliza-style]')) {
        const link = doc.createElement('link');
        link.rel = 'stylesheet';
        link.href = '/lavanderia-visual-v160.css?v=164';
        link.dataset.mobilizaStyle = '';
        doc.head.appendChild(link);
      }
    }

    const fit = () => {
      frame.style.height = Math.max(620, content.offsetHeight) + 'px';
    };
    observer.current = new ResizeObserver(fit);
    observer.current.observe(content);
    fit();
  }

  return <iframe
    className="lavanderia-frame"
    src={'/lavanderia/controle/' + path + fragment}
    title={title}
    allow={camera ? 'camera' : undefined}
    onLoad={fitToContents}
  />;
}
