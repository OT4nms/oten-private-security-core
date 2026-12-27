import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'oten-cpp/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
