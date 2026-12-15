let sessionToken: string | null = null;

export const getAuthToken = (): string | null => {
    return sessionToken;
};

export const setAuthToken = (token: string): void => {
    sessionToken = token;
};

export const clearAuthToken = (): void => {
    sessionToken = null;
};

export const authenticatedFetch = async (url: string, options: RequestInit = {}) => {
    const token = getAuthToken();
    const headers = new Headers(options.headers || {});
    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }

    const response = await fetch(url, { ...options, headers });
    if (response.status === 401 || response.status === 403) {
        clearAuthToken();
        window.dispatchEvent(new Event('auth_error'));
    }
    return response;
};
