import Constants from 'expo-constants';
import { Platform } from 'react-native';

const config = Constants.expoConfig;
const version = config?.version;
const buildNumber = Platform.select<number | string>({
  android: config?.android?.versionCode,
  ios: config?.ios?.buildNumber,
});

export const appVersionLabel = version
  ? [version, buildNumber].filter(Boolean).join('+')
  : null;
