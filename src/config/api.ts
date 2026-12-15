// config/api.ts
// API Configuration for local development and Render deployment

// Detect environment
const isLocalhost = window.location.hostname === 'localhost';

const DEFAULT_RENDER_BACKEND_URL = 'https://interview-vault-ai-powered-interview.onrender.com';

const isLocalEnvironment =
    import.meta.env.DEV ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';

// Base URLs for different environments
// Priority:
// 1. If running on localhost, always use local Python FastAPI server (port 3001)
// 2. If VITE_API_URL is set AND not on localhost, use it
// 3. Otherwise (Production on Render), use relative /api path
const getApiBaseUrl = (): string => {
    // Use environment variable or default to relative /api
    // This allows Nginx to handle the proxying in Docker/Production
    // And Vite proxy to handle it in local development
    return import.meta.env.VITE_API_URL || '/api';
};

export const API_BASE_URL = getApiBaseUrl();

// Helper to get full endpoint URL
export const getApiEndpoint = (functionName: string): string => {
    return `${API_BASE_URL}/${functionName}`;
};

const toHealthEndpoint = (url: string): string => {
    const clean = url.replace(/\/+$/, '');
    if (clean.endsWith('/api/health')) {
        return clean;
    }
    if (clean.endsWith('/api')) {
        return `${clean}/health`;
    }
    return `${clean}/api/health`;
};

/**
 * Resolve the backend health endpoint URL.
 * In production, hits the public backend Render URL directly so Render's edge router wakes it up.
 */
export const getBackendHealthUrl = (): string => {
    if (isLocalEnvironment) {
        return toHealthEndpoint(API_BASE_URL);
    }

    const configuredBackendUrl = (import.meta.env.VITE_BACKEND_URL as string | undefined)?.trim();
    if (configuredBackendUrl) {
        return toHealthEndpoint(configuredBackendUrl);
    }

    if (API_BASE_URL.startsWith('http://') || API_BASE_URL.startsWith('https://')) {
        return toHealthEndpoint(API_BASE_URL);
    }

    return toHealthEndpoint(DEFAULT_RENDER_BACKEND_URL);
};

// Log configuration on module load
console.log('🔧 API Configuration:');
console.log('   Environment:', isLocalhost ? 'Development (Local)' : 'Production (Render)');
console.log('   Base URL:', API_BASE_URL);
console.log('   Wake-up Health URL:', getBackendHealthUrl());
console.log('   Interview Questions Endpoint:', getApiEndpoint('generate-interview-questions'));

export default API_BASE_URL;