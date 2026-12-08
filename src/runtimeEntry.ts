// SPDX-License-Identifier: AGPL-3.0-only

export * from './index';

declare const __WFX_VERSION__: string;
declare const __WFX_COMMIT_SHA__: string;

export const WEATHER_FX_VERSION: string =
  typeof __WFX_VERSION__ !== 'undefined' ? __WFX_VERSION__ : '0.0.0';

export const WEATHER_FX_COMMIT_SHA: string =
  typeof __WFX_COMMIT_SHA__ !== 'undefined' ? __WFX_COMMIT_SHA__ : 'dev';
