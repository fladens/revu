declare const __REVU_BUILD_ID__: string | undefined;

export const BUILD_ID = typeof __REVU_BUILD_ID__ === 'string' ? __REVU_BUILD_ID__ : 'dev';
