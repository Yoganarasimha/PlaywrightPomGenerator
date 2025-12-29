#!/usr/bin/env node

/**
 * CLI entry point for playwright-page-object-generator
 * Allows running the interactive scraper from command line
 */

import { main } from './index.js';

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
