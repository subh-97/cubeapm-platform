// The recorded storefront: what a session replay plays, and what a scripted
// monitor's browser saw. A data module wants shopLayout.js and
// shopCatalogue.js by their own names; this file brings the components too.

export { default as ShopScreen } from './ShopScreen'
export { default as ScaledStage } from './ScaledStage'
export { default as BrowserFrame } from './BrowserFrame'
export { stageFit } from './stageFit'
export * from './shopLayout'
export * from './shopCatalogue'
