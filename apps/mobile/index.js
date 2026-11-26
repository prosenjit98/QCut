/**
 * QCut — bare React Native entry point.
 * @format
 */
import 'react-native-get-random-values';
import { AppRegistry } from 'react-native';
import { registerBackgroundPushHandler } from './src/lib/push';
import App from './src/App';
import { name as appName } from './app.json';

// Must be registered outside of the React tree: FCM data messages in the background / killed state
// (owner presence pings are acknowledged from here, BR-16).
registerBackgroundPushHandler();

AppRegistry.registerComponent(appName, () => App);
