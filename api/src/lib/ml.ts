/** Where the ML service answers. */
export const mlUrl = () => process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';
