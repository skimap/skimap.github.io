import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// Only what finds mistakes: the compiler checks the types, and style is nobody's business here.
export default tseslint.config(
    { ignores: ['dist', 'node_modules', 'public'] },
    {
        files: ['**/*.{ts,tsx}'],
        extends: [tseslint.configs.base],
        plugins: { 'react-hooks': reactHooks },
        linterOptions: { reportUnusedDisableDirectives: true },
        rules: {
            'react-hooks/rules-of-hooks': 'error',
            'react-hooks/exhaustive-deps': 'warn',
            'no-debugger': 'error',
            'no-dupe-else-if': 'error',
            'no-self-compare': 'error',
            'no-unsafe-finally': 'error',
            'no-var': 'error',
            'prefer-const': 'error',
        },
    },
);
