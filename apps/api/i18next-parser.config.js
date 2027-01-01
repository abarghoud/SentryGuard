module.exports = {
  output: 'src/locales/$LOCALE/$NAMESPACE.json',
  input: 'src/**/*.{ts,tsx}',
  functions: ['t'],
  defaultNamespace: 'common',
  namespaceSeparator: false,
  keySeparator: false,
  sort: true,
  indentation: 2,
  locales: ['en', 'fr'],
  defaultValue: (locale, namespace, key) => {
    if (locale === 'en') {
      return key;
    }

    return '';
  },
  keepRemoved: true,
  lexers: {
    ts: ['JavascriptLexer'],
    tsx: ['JavascriptLexer'],
  },
};
