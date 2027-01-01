/** Quarter-scale furniture and detail props. Only the renderers (`renderer`, `DynamicProps`) need three.js. */
export * from './schema';
export * from './mesher';
export * from './placement';
export * from './shatter';
export * from './field';
export { PROPS, getProp } from './catalog';
export { MicroDebrisPool, PropRenderer, propGeometry, type PropRendererOptions, type PropUniforms } from './renderer';
export { LOOSE, LooseProps, type Blow, type LooseBody, type LooseRow } from './loose';
export { DynamicProps } from './DynamicProps';
