import { render } from 'preact';
import '@fontsource/roboto/400.css';
import './styles.css';
import { App } from './ui/App';

render(<App />, document.getElementById('app')!);
