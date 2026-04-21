import { DocParser } from "./dist/docs/doc-parser.js";

async function test() {
    const parser = new DocParser("/Users/kristian/Developer/pde/help/API");
    console.log("Initializing parser...");
    const results = await parser.searchClasses("ServerAPI");
    console.log(`Found ${results.length} results:`);
    results.forEach(r => console.log(`- ${r.fullName}`));

    if (results.length > 0) {
        console.log("\nFetching details for first result...");
        const detail = await parser.getClassDetail(results[0].fullName);
        console.log(`Class: ${detail?.fullName}`);
        console.log(`Methods: ${detail?.methods.length}`);
    }
}

test().catch(console.error);
