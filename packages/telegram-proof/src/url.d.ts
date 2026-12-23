/** The address that Vite gives a file in the finished site. */
declare module "*?url" {
  const address: string;
  export default address;
}

/** The same, for a file so small that Vite would write it into the script. */
declare module "*?url&no-inline" {
  const address: string;
  export default address;
}
