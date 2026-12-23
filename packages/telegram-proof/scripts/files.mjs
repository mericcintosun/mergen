// Makes the large files of the prover in files/, and checks those that are there. See
// src/files.ts for what they are. The site's build does the same by itself (src/vite.ts).
import { makeFiles } from "../src/files.ts";

await makeFiles();
