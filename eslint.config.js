const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  {
    ignores: ['node_modules/**', 'coverage/**', 'template/**'],
  },
  js.configs.recommended,
  {
    files: ['**/*.js', 'bin/pomelo'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      // 这个仓库是 2012 年起的 ES5 代码，以下规则不适用或与既有风格冲突
      curly: 'off',
      camelcase: 'off',
      eqeqeq: 'off',
      'no-empty': 'off',
      'no-redeclare': 'off',
      'no-fallthrough': 'off',
      'no-prototype-builtins': 'off',
      'no-useless-escape': 'off',
      'no-control-regex': 'off',
      'no-constant-condition': 'off',
      'no-async-promise-executor': 'off',
      'no-unused-private-class-members': 'off',
      // 该代码库里 !!x 是惯用写法，转换会带来大量无意义的改动
      'no-extra-boolean-cast': 'off',
      'no-useless-assignment': 'off',
      // 未使用变量已在 2026-12 全量清理（37 处），提升为 error 防回退；
      // args 仍然不检查：回调形参保留是为了对齐签名，删掉反而降低可读性
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['test/**/*.js'],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.mocha,
      },
    },
    rules: {
      // console 用例会临时替换 process.exit / setTimeout 来压缩等待时间
      'no-global-assign': 'off',
    },
  },
];
