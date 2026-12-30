"use strict";

// Re-score saved, post-policy replies. Never ask a model to generate a new one.
const { readFileSync } = require("node:fs");
const evaluate = require("./assert-contract.cjs");

const batch = JSON.parse(readFileSync(0, "utf8"));
const verdicts = batch.map(({ output, vars }) => evaluate(output, { vars }));
process.stdout.write(JSON.stringify(verdicts));
