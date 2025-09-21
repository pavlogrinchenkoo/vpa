// eslint.config.cjs
const js = require('@eslint/js');
const tseslint = require('typescript-eslint');

module.exports = [
    // 1) Игнорируем конфиги и сборочные папки, чтобы ESLint не пытался их линтить
    {
        ignores: [
            '**/node_modules/**',
            '**/dist/**',
            '**/lib/**',
            'eslint.config.*',
            '.eslintrc.*'
        ]
    },

    // 2) Базовые рекомендации
    js.configs.recommended,
    ...tseslint.configs.recommended,

    // 3) Общие правила для .ts/.js
    {
        files: ['**/*.{ts,js}'],
        rules: {
            'object-curly-spacing': ['error', 'always'],
            'eol-last': ['error', 'always'],
            'semi': ['error', 'always'],
            'new-cap': ['error', { capIsNewExceptions: ['Router'] }],

            // Уберём ругань на {} (или замени в коде на unknown/object — см. ниже)
            '@typescript-eslint/no-empty-object-type': 'off',

            // Не считаем ошибкой неиспользуемые переменные с префиксом _
            '@typescript-eslint/no-unused-vars': ['error', {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_'
            }]
        }
    }
];