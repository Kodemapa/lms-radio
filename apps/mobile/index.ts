// Must stay the first import: repairs a broken native Math.random() before any
// library (React Navigation route keys, etc.) uses it.
import './src/utils/math-random-guard';
import { registerRootComponent } from 'expo';
import { AppRegistry } from 'react-native';
import App from './App';
import { CLASS_ACTIVITIES_SURFACE } from './modules/live-watermark';
import { ClassActivitiesSurface } from './src/screens/live/ClassActivitiesSurface';

registerRootComponent(App);
// Learner's Q&A / Quiz panel inside Zoom's meeting screen (modules/live-watermark ClassActivities.kt).
AppRegistry.registerComponent(CLASS_ACTIVITIES_SURFACE, () => ClassActivitiesSurface);
