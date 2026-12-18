/** Tests read the contracts' source, so that the two lists of error numbers cannot drift apart. */
declare module "*.rs?raw" {
  const source: string;
  export default source;
}
