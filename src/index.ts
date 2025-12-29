import { WebScraperOrchestrator } from './main/webScraperOrchestrator.js';
import type { ScraperConfig } from './utils/types.js';
import { logger } from './utils/logger.js';
import * as readline from 'readline';

/**
 * Normalizes a URL by intelligently adding http:// or https:// if missing
 * Defaults to https:// for security, but uses http:// for localhost/127.0.0.1
 */
function normalizeUrl(input: string): string {
  const trimmed = input.trim();
  
  // Already has a protocol
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  
  // Check if it's localhost or local IP
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  
  // Default to https for all other URLs
  return `https://${trimmed}`;
}

/**
 * Interactive Web Scraper
 * 
 * This tool prompts the user for:
 * 1. URL to scrape
 * 2. Page object class name
 * Then generates Playwright page objects with optimized locators
 */

function createReadlineInterface() {
  return readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
}

function question(rl: readline.Interface, query: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(query, (answer) => {
      resolve(answer);
    });
  });
}

async function main() {
  const rl = createReadlineInterface();

  try {
    console.log('\n=================================================');
    console.log('🎭 Playwright Page Object Generator');
    console.log('=================================================\n');

    // Prompt for URL
    const urlInput = await question(rl, 'Enter the URL to scrape: ');
    if (!urlInput || !urlInput.trim()) {
      throw new Error('URL is required');
    }
    
    // Normalize URL with intelligent http/https handling
    const url = normalizeUrl(urlInput);

    // Prompt for page object name
    const className = await question(rl, 'Enter the page object class name (e.g., HomePage, LoginPage): ');
    if (!className || !className.trim()) {
      throw new Error('Page object class name is required');
    }

    // Prompt for output directory
    const outputPathInput = await question(rl, 'Enter output directory (default: pages): ');
    const baseOutputPath = outputPathInput.trim() || 'pages';
    // Create subfolder based on className in kebab-case
    const classNameKebab = className.trim().replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
    const outputPath = `${baseOutputPath}/${classNameKebab}`;

    console.log('\n-------------------------------------------------');
    console.log(`📍 URL: ${url.trim()}`);
    console.log(`📝 Page Object: ${className.trim()}`);
    console.log(`📁 Output: ${outputPath}`);
    console.log(`🖥️  Mode: Interactive (Paused on Start)`);
    console.log('-------------------------------------------------\n');

    const config: ScraperConfig = {
      url: url.trim(),
      className: className.trim(),
      includeNonInteractive: true,
      maxDepth: 999,
      excludeSelectors: [
        'script',
        'style',
        'noscript',
        'svg',
        'path',
      ],
      generateTypeScript: true,
      headless: false,
      waitForContentMs: 0,
    };

    logger.info('Starting web scraping process');
    const scraper = new WebScraperOrchestrator(config);
    
    // Interactive Mode - starts paused
    await scraper.initializeAndNavigate();
    
    console.log('\n🎨 Interactive Mode (Paused)');
    console.log('=================================================');
    console.log('⏸️  Scraper is PAUSED - click "▶️ Resume Selection" to start');
    console.log('👆 Click on elements in the browser to select them');
    console.log('⏸️  Click "Pause" to interact with the page');
    console.log('✅ Click "Done" when finished');
    console.log('❌ Click "Cancel" to abort');
    console.log('🗑️  Click "Clear" to remove all selections');
    console.log('=================================================\n');
    
    // Start interactive selection (starts paused)
    const result = await scraper.scrapeInteractive();
    
    if (result.elements.length === 0) {
      console.log('\n⚠️  No elements selected. Scraping cancelled.\n');
      return;
    }
    
    console.log('\n=================================================');
    console.log('✅ Interactive scraping completed!');
    console.log('=================================================');
    console.log(`📊 Selected Elements: ${result.elements.length}`);
    console.log(`🎯 Unique Locators: ${result.metadata?.uniqueLocators || 0}`);
    console.log(`📁 Output Directory: ${outputPath}`);
    console.log('=================================================\n');

  } catch (error) {
    logger.error('Error in scraping process', error);
    console.error('\n❌ Error:', error instanceof Error ? error.message : 'Unknown error');
    process.exit(1);
  } finally {
    rl.close();
  }
}

// Run if executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

export { main };
