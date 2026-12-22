// Must stay the first import: repairs a broken native Math.random() before any
// library (React Navigation route keys, etc.) uses it.
import './src/utils/math-random-guard';
import { registerRootComponent } from 'expo';
import App from './App';

registerRootComponent(App);
