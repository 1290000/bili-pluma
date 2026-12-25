import { render } from 'preact';
import { App } from './app';
import { initFx } from './lib/fx';
import { initTheme } from './lib/theme';
import '@ui-kit/tokens.css';
import './design/preview-tokens.css';
import '@ui-kit/base-lite.css';
import './design/base.css';
import './shell/shell.css';
import '@ui-kit/button.css';
import '@ui-kit/segmented.css';
import '@ui-kit/field.css';
import '@ui-kit/selection.css';
import '@ui-kit/dialog.css';
import '@ui-kit/toast.css';
import '@ui-kit/popover.css';
import '@ui-kit/menu.css';
import '@ui-kit/select.css';
import '@ui-kit/tooltip.css';
import '@ui-kit/floating.css';
import '@ui-kit/glasspop.css';
import '@ui-kit/icon.css';
import './ui/showcase.css';
import '@ui-kit/feedback.css';
import './sections/foundations.css';
import './sections/components.css';
import './preview/preview.css';

function bootstrap(): void {
  initFx();
  initTheme();
  const root = document.getElementById('app');
  if (!root) {
    console.error('Showcase 根节点 #app 缺失，无法挂载应用。');
    return;
  }
  render(<App />, root);
}

bootstrap();
