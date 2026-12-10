import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// No real Firebase in tests: each test sets auth.currentUser itself.
vi.mock('../src/lib/firebase', () => ({ auth: { currentUser: null }, default: {} }));

afterEach(() => cleanup());
