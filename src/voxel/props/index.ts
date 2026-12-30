/** Quarter-scale furniture and detail props. The renderer is the only module that needs three.js. */
export * from './schema';
export * from './mesher';
export * from './placement';
export * from './shatter';
export * from './field';
export { PROPS, getProp } from './catalog';
export { MicroDebrisPool, PropRenderer, propGeometry, type PropRendererOptions, type PropUniforms } from './renderer';
