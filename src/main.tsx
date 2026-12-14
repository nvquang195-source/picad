import { render } from 'preact';
// Font giao diện: Be Vietnam Pro (thiết kế riêng cho tiếng Việt)
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
// Font chữ trong bản vẽ: Roboto (đủ dấu tiếng Việt, số rõ ràng)
import '@fontsource/roboto/400.css';
import './styles.css';
import { App } from './ui/App';

render(<App />, document.getElementById('app')!);
