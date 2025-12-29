import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import * as fs from 'fs/promises';
import * as path from 'path';
import { DOMParserService } from '../helpers/domParserService.js';
import { LocatorStrategyAnalyzer } from '../helpers/locatorStrategyAnalyzer.js';
import { PageObjectGenerator } from '../helpers/pageObjectGenerator.js';
import { LLMScraperService } from '../helpers/llmScraperService.js';
import { StructurePatternDetector } from '../helpers/structurePatternDetector.js';
import { InteractiveScraperService } from '../helpers/interactiveScraperService.js';
import type {
  ScraperConfig,
  DOMElement,
  PageObjectModel,
  PageObjectElement,
} from '../utils/types.js';
import { logger } from '../utils/logger.js';

/**
 * WebScraperOrchestrator
 * Follows Facade Pattern - provides simplified interface to complex subsystems
 * Follows Dependency Inversion Principle - depends on abstractions
 * Coordinates all scraping services to generate page objects
 */
export class WebScraperOrchestrator {
  private browser: Browser | null = null;
  private page: Page | null = null;
  private config: ScraperConfig;

  constructor(config: ScraperConfig) {
    const className = config.className || this.generateClassName(config.url);
    // Create subfolder based on className if outputPath is not provided or doesn't include className
    let finalOutputPath = config.outputPath;
    if (!finalOutputPath) {
      const classNameKebab = this.toKebabCase(className);
      finalOutputPath = path.join(process.cwd(), 'pages', classNameKebab);
    }
    
    this.config = {
      ...config,
      outputPath: finalOutputPath,
      className: className,
      includeNonInteractive: config.includeNonInteractive ?? false,
      maxDepth: config.maxDepth ?? 10,
      excludeSelectors: config.excludeSelectors ?? [
        '[class*="ad-"]',
        '[class*="advertisement"]',
        '[id*="ad-"]',
        'script',
        'style',
        'noscript',
      ],
      generateTypeScript: config.generateTypeScript ?? true,
      headless: config.headless ?? true,
    };
  }

  /**
   * Main orchestration method - coordinates the entire scraping process
   */
  public async scrape(): Promise<PageObjectModel> {
    try {
      logger.info('Starting web scraping process', { url: this.config.url });

      // Step 1: Initialize browser
      await this.initializeBrowser();

      // Step 2: Navigate to page
      await this.navigateToPage();

      // Step 3-6: Continue with scraping
      return await this.continueScrapingFromCurrentPage();
    } catch (error) {
      logger.error('Error during web scraping', error);
      throw error;
    } finally {
      await this.cleanup();
    }
  }

  /**
   * Initialize browser and navigate to page (for interactive mode)
   */
  public async initializeAndNavigate(): Promise<void> {
    logger.info('Initializing browser for interactive mode', { url: this.config.url });
    await this.initializeBrowser();
    await this.navigateToPageInteractive();
  }

  /**
   * Continue scraping from current page state (after user interaction)
   */
  public async continueScrapingFromCurrentPage(): Promise<PageObjectModel> {
    try {
      // Step 3: LLM-based page analysis (if API key available)
      let llmAnalysis;
      if (process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY) {
        logger.info('Running LLM-based intelligent page analysis...');
        const llmService = new LLMScraperService(this.page!, this.config);
        llmAnalysis = await llmService.analyzePage();
        logger.info('LLM Analysis:', {
          description: llmAnalysis.pageDescription,
          suggestedElements: llmAnalysis.suggestedElements.length,
        });
      }

      // Step 4: Parse DOM
      const elements = await this.parseDOM();
      logger.info(`Extracted ${elements.length} elements from DOM`);

      // Step 5: Detect structural patterns (tables, lists, accordions, etc.)
      const patternDetector = new StructurePatternDetector(this.page!);
      const structures = await patternDetector.detectPatterns(elements);
      const structuresSummary = structures.map(s => `${s.pattern}(${s.itemElements.length} items)`).join(', ');
      logger.info(`Detected ${structures.length} structural patterns: ${structuresSummary}`);

      // Step 6: Filter out individual items that are part of structures
      let filteredElements = patternDetector.filterStructuralElements(elements, structures);
      logger.info(`Filtered to ${filteredElements.length} elements after removing structural items`);

      // Step 7: Filter elements using LLM suggestions (if available)
      if (llmAnalysis && llmAnalysis.suggestedElements.length > 0) {
        const llmService = new LLMScraperService(this.page!, this.config);
        filteredElements = llmService.filterElementsByLLMSuggestions(
          filteredElements,
          llmAnalysis.suggestedElements
        );
        logger.info(`LLM filtered to ${filteredElements.length} important elements`);
      }

      // Step 8: Analyze and generate locators
      const pageObjectElements = await this.generateLocators(filteredElements, llmAnalysis);
      logger.info(`Generated ${pageObjectElements.length} page object elements`);

      // Step 9: Create page object model
      const pageObjectModel = this.createPageObjectModel(pageObjectElements);
      if (llmAnalysis?.pageDescription) {
        pageObjectModel.description = llmAnalysis.pageDescription;
      }

      // Step 10: Generate code with structures
      await this.generateOutput(pageObjectModel, structures);

      logger.info('Web scraping completed successfully');
      return pageObjectModel;
    } catch (error) {
      logger.error('Error during scraping continuation', error);
      throw error;
    } finally {
      await this.cleanup();
    }
  }

  /**
   * Interactive scraping mode - user clicks elements to select
   */
  public async scrapeInteractive(): Promise<PageObjectModel> {
    try {
      logger.info('Starting interactive element selection');

      // Start interactive mode
      const interactiveService = new InteractiveScraperService(this.page!);
      const result = await interactiveService.startInteractiveMode();

      // Store custom testId attribute if set
      if (result.customTestIdAttribute) {
        (this.config as any).customTestIdAttribute = result.customTestIdAttribute;
        logger.info(`Using custom testId attribute: ${result.customTestIdAttribute}`);
      }

      if (result.elements.length === 0) {
        logger.info('No elements selected, returning empty model');
        return this.createPageObjectModel([]);
      }

      logger.info(`User selected ${result.elements.length} elements`);

      // Generate locators for selected elements
      const pageObjectElements = await this.generateLocators(result.elements);
      logger.info(`Generated ${pageObjectElements.length} page object elements`);

      // Create and generate page object model
      const pageObjectModel = this.createPageObjectModel(pageObjectElements);
      await this.generateOutput(pageObjectModel);

      logger.info('Interactive scraping completed successfully');
      return pageObjectModel;
    } catch (error) {
      logger.error('Error during interactive scraping', error);
      throw error;
    } finally {
      await this.cleanup();
    }
  }

  /**
   * Initialize Playwright browser
   */
  private async initializeBrowser(): Promise<void> {
    logger.info('Initializing browser', { headless: this.config.headless });

    this.browser = await chromium.launch({
      headless: this.config.headless ?? true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--start-maximized', // Maximize window on launch
      ],
    });

    const context = await this.browser.newContext({
      viewport: null, // Disable fixed viewport, use full screen size
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    });

    this.page = await context.newPage();
    
    // Maximize the browser window to use all available screen space
    await this.page.evaluate(() => {
      window.moveTo(0, 0);
      window.resizeTo(window.screen.width, window.screen.height);
    }).catch(() => {
      // Window resize may fail in headless; ignore
    });
    
    // Listen to console logs from the browser (log all messages to help debug overlay issues)
    this.page.on('console', (msg) => {
      const text = msg.text();
      // Log scraper-related messages and all warnings/errors
      if (text.includes('[Scraper]') || msg.type() === 'warning' || msg.type() === 'error') {
        logger.info(`Browser [${msg.type()}]: ${text}`);
      }
    });
    
    logger.info('Browser initialized successfully');
  }

  /**
   * Navigate to target page
   */
  private async navigateToPage(): Promise<void> {
    if (!this.page) {
      throw new Error('Page not initialized');
    }

    logger.info('Navigating to page', { url: this.config.url });
    
    // Wait for network to be idle
    await this.page.goto(this.config.url, {
      waitUntil: 'networkidle',
      timeout: 60000,
    });
    
    // Additional wait for dynamic content to render (SPAs like React, Angular, etc.)
    const waitTime = this.config.waitForContentMs ?? 2000;
    logger.info('Waiting for dynamic content to render...', { waitTimeMs: waitTime });
    
    // Wait for body to be present
    await this.page.waitForSelector('body', { timeout: 10000 });
    
    // Wait for common interactive elements to be loaded
    await this.page.waitForTimeout(waitTime); // Give JS time to execute
    
    // Try to wait for common dynamic content indicators
    try {
      // Wait for any of these common selectors that indicate content is loaded
      await Promise.race([
        this.page.waitForSelector('button', { timeout: 3000 }),
        this.page.waitForSelector('a', { timeout: 3000 }),
        this.page.waitForSelector('input', { timeout: 3000 }),
        this.page.waitForSelector('[role]', { timeout: 3000 }),
      ]).catch(() => {
        logger.warn('No interactive elements found quickly, proceeding anyway');
      });
    } catch (error) {
      logger.warn('Timeout waiting for interactive elements, proceeding with scraping');
    }
    
    logger.info('Page loaded successfully');
  }

  /**
   * Navigate to page in interactive mode (minimal waiting)
   */
  private async navigateToPageInteractive(): Promise<void> {
    if (!this.page) {
      throw new Error('Page not initialized');
    }

    logger.info('Navigating to page in interactive mode', { url: this.config.url });
    
    // Wait for network idle to handle redirects (SAML, SSO, etc.)
    try {
      await this.page.goto(this.config.url, {
        waitUntil: 'networkidle', // Wait for all redirects to complete
        timeout: 90000, // Increased timeout for SSO redirects
      });
    } catch (err) {
      // networkidle can sometimes hang for large single-page apps or sites that stream
      // If it times out, fall back to a more permissive load strategy so scraping can continue.
  logger.warn('Timeout waiting for networkidle, falling back to domcontentloaded', { error: String(err) });
      try {
        await this.page.goto(this.config.url, { waitUntil: 'domcontentloaded', timeout: 90000 });
      } catch (innerErr) {
  logger.warn('Fallback navigation also failed, proceeding anyway', { error: String(innerErr) });
      }
    }
    
    // Wait for body to ensure page is ready
    await this.page.waitForSelector('body', { timeout: 10000 });
    
    // Additional buffer for any final JS initialization
    await this.page.waitForTimeout(1500);
    
    logger.info('Page navigation completed - ready for interactive mode');
  }

  /**
   * Parse DOM using DOMParserService
   */
  private async parseDOM(): Promise<DOMElement[]> {
    if (!this.page) {
      throw new Error('Page not initialized');
    }

    const parserService = new DOMParserService(this.page, this.config);
    const elements = await parserService.parsePage();

    // Log statistics
    const stats = parserService.getElementStats(elements);
    logger.info('DOM parsing statistics', stats);

    // Filter to get most relevant elements
    const filteredElements = this.config.includeNonInteractive
      ? elements
      : parserService.filterElements(elements, { interactive: true });

    return filteredElements;
  }

  /**
   * Generate optimized locators for all elements
   */
  private async generateLocators(
    elements: DOMElement[],
    llmAnalysis?: any
  ): Promise<PageObjectElement[]> {
    if (!this.page) {
      throw new Error('Page not initialized');
    }

    logger.info('Analyzing elements and generating locators');
    const analyzer = new LocatorStrategyAnalyzer(this.page);
    const generator = new PageObjectGenerator();
    const llmService = llmAnalysis ? new LLMScraperService(this.page, this.config) : null;
    
    const pageObjectElements: PageObjectElement[] = [];
    const usedNames = new Set<string>(); // Track used names to prevent duplicates
    const usedLocators = new Map<string, PageObjectElement>(); // Track locators to prevent duplicates
    
    logger.info(`Starting locator generation for ${elements.length} elements`);
    
    // Get custom testId attribute if set
    const customTestIdAttribute = (this.config as any).customTestIdAttribute;

    for (let elementIndex = 0; elementIndex < elements.length; elementIndex++) {
      const element = elements[elementIndex];
      try {
        // Validate element has required properties
        if (!element || typeof element !== 'object') {
          logger.warn(`[Element ${elementIndex}] Skipping: invalid element object`);
          continue;
        }

        if (!element.tagName || !element.tagName.trim()) {
          logger.warn(`[Element ${elementIndex}] Skipping: missing or empty tagName`);
          continue;
        }

        logger.info(`[Element ${elementIndex}] Processing: tagName=${element.tagName}, id=${element.id || '(none)'}`);

        // Analyze element to get best locator, passing custom testId attribute
        const locator = await analyzer.analyzeElement(element, customTestIdAttribute);

        // Validate locator
        if (!locator || !locator.value || !locator.strategy) {
          logger.warn(`[Element ${elementIndex}] Skipping: invalid locator`, { locator });
          continue;
        }

        logger.info(`[Element ${elementIndex}] Locator generated: strategy=${locator.strategy}, confidence=${locator.confidence}`);

        // Create a unique key for this locator based on strategy and value
        const locatorKey = `${locator.strategy}::${locator.value}`;
        
        // Check if we already have this exact locator
        if (usedLocators.has(locatorKey)) {
          logger.info(`[Element ${elementIndex}] Skipping: duplicate locator already processed`);
          continue;
        }

        // Try to get LLM-enhanced name and description
        let name: string;
        let description: string | undefined;
        
        if (llmService && llmAnalysis?.suggestedElements) {
          const enhanced = llmService.enhanceElementName(element, llmAnalysis.suggestedElements);
          name = enhanced.name || this.generateUniqueName(element, usedNames);
          description = enhanced.description || this.generateElementDescription(element);
        } else {
          name = this.generateUniqueName(element, usedNames);
          description = this.generateElementDescription(element);
        }

        // Determine capabilities and actions
        const capabilities = generator.determineElementCapabilities(
          element.role || element.tagName
        );
        const actions = generator.determineSuggestedActions(
          element.role || element.tagName,
          capabilities
        );

        const pageObjectElement: PageObjectElement = {
          name,
          description,
          locator,
          elementType: element.role || element.tagName,
          isRequired: locator.confidence > 80,
          actions,
          attributes: element.attributes, // Include all HTML attributes
        };

        pageObjectElements.push(pageObjectElement);
        usedLocators.set(locatorKey, pageObjectElement); // Mark this locator as used

        logger.info(`[Element ${elementIndex}] Successfully added to page object: name=${name}`);
      } catch (error) {
        logger.warn(`[Element ${elementIndex}] Failed to generate locator for element`, {
          tagName: element?.tagName,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    logger.info(`Locator generation complete: ${pageObjectElements.length} elements added (${elements.length - pageObjectElements.length} skipped)`);
    return pageObjectElements;
  }

  /**
   * Create page object model from elements
   */
  private createPageObjectModel(
    elements: PageObjectElement[]
  ): PageObjectModel {
    const pageName = this.config.className || 'UnknownPage';
    const uniqueLocators = elements.filter((el) => el.locator.isUnique).length;

    return {
      pageName,
      url: this.config.url,
      elements,
      timestamp: new Date(),
      metadata: {
        totalElements: elements.length,
        interactiveElements: elements.filter((el) => el.isRequired).length,
        uniqueLocators,
      },
    };
  }

  /**
   * Generate output files
   */
  private async generateOutput(model: PageObjectModel, structures: any[] = []): Promise<void> {
    const generator = new PageObjectGenerator();
    
    // Set structures for special handling
    if (structures.length > 0) {
      generator.setStructures(structures);
      logger.info(`Including ${structures.length} structural patterns in page object`);
    }
    
    // Set custom testId attribute if configured
    const customTestIdAttribute = (this.config as any).customTestIdAttribute;
    if (customTestIdAttribute) {
      generator.setCustomTestIdAttribute(customTestIdAttribute);
      logger.info(`Using custom testId attribute: ${customTestIdAttribute}`);
    }
    
    const outputDir = this.config.outputPath!;

    // Ensure output directory exists
    await fs.mkdir(outputDir, { recursive: true });

    if (this.config.generateTypeScript) {
      // Generate TypeScript page object
      const tsCode = generator.generateTypeScriptPageObject(model);
      const tsFilePath = path.join(
        outputDir,
        `${this.toKebabCase(model.pageName)}.page.ts`
      );
      await fs.writeFile(tsFilePath, tsCode, 'utf-8');
      logger.info(`Generated TypeScript page object`, { path: tsFilePath });
    }

    // Generate JSON model
    const jsonData = generator.generateJSON(model);
    const jsonFilePath = path.join(
      outputDir,
      `${this.toKebabCase(model.pageName)}.json`
    );
    await fs.writeFile(jsonFilePath, jsonData, 'utf-8');
    logger.info(`Generated JSON model`, { path: jsonFilePath });

    // Generate markdown report
    const markdown = generator.generateMarkdownReport(model);
    const mdFilePath = path.join(
      outputDir,
      `${this.toKebabCase(model.pageName)}.md`
    );
    await fs.writeFile(mdFilePath, markdown, 'utf-8');
    logger.info(`Generated Markdown report`, { path: mdFilePath });
  }

  /**
   * Cleanup resources
   */
  private async cleanup(): Promise<void> {
    try {
      if (this.browser) {
        await this.browser.close();
        logger.info('Browser closed');
      }
    } catch (error) {
      logger.error('Error during cleanup', error);
    }
  }

  /**
   * Generate a meaningful element name with robust error handling
   */
  private generateElementName(element: DOMElement): string {
    try {
      // Priority 1: Use custom name if provided by user
      if (element.customName && element.customName.trim()) {
        const sanitized = this.sanitizePropertyName(element.customName);
        if (sanitized && sanitized !== '') {
          logger.debug(`Name generation: using custom name: ${element.customName} -> ${sanitized}`);
          return sanitized;
        }
      }

      // Priority 2: Try different sources for name
      if (element.testId && element.testId.trim()) {
        const sanitized = this.sanitizePropertyName(element.testId);
        if (sanitized && sanitized !== '') {
          logger.debug(`Name generation: using testId: ${element.testId} -> ${sanitized}`);
          return sanitized;
        }
      }

      if (element.ariaLabel && element.ariaLabel.trim()) {
        const sanitized = this.sanitizePropertyName(element.ariaLabel);
        if (sanitized && sanitized !== '') {
          logger.debug(`Name generation: using ariaLabel: ${element.ariaLabel} -> ${sanitized}`);
          return sanitized;
        }
      }

      if (element.id && element.id.trim()) {
        const sanitized = this.sanitizePropertyName(element.id);
        if (sanitized && sanitized !== '') {
          logger.debug(`Name generation: using id: ${element.id} -> ${sanitized}`);
          return sanitized;
        }
      }

      if (element.attributes && element.attributes['name'] && element.attributes['name'].trim()) {
        const sanitized = this.sanitizePropertyName(element.attributes['name']);
        if (sanitized && sanitized !== '') {
          logger.debug(`Name generation: using name attr: ${element.attributes['name']} -> ${sanitized}`);
          return sanitized;
        }
      }

      if (element.textContent && element.textContent.length < 50 && element.textContent.trim()) {
        const sanitized = this.sanitizePropertyName(element.textContent);
        if (sanitized && sanitized !== '') {
          logger.debug(`Name generation: using textContent: ${element.textContent} -> ${sanitized}`);
          return sanitized;
        }
      }

      if (element.placeholder && element.placeholder.trim()) {
        const sanitized = this.sanitizePropertyName(element.placeholder);
        if (sanitized && sanitized !== '') {
          logger.debug(`Name generation: using placeholder: ${element.placeholder} -> ${sanitized}`);
          return sanitized;
        }
      }

      // Fallback to tag name with random suffix
      const tagName = element.tagName && element.tagName.trim() ? element.tagName : 'element';
      const suffix = Math.random().toString(36).substring(2, 6);
      const fallback = `${tagName}${suffix}`;
      logger.debug(`Name generation: using fallback: ${fallback}`);
      return fallback;
    } catch (err) {
      logger.warn('Error generating element name, using ultimate fallback', { error: String(err) });
      // Ultimate fallback
      const ultimate = `element${Math.random().toString(36).substring(2, 8)}`;
      return ultimate;
    }
  }

  /**
   * Generate a unique element name, ensuring no duplicates
   */
  private generateUniqueName(element: DOMElement, usedNames: Set<string>): string {
    let baseName = this.generateElementName(element);
    let finalName = baseName;
    let counter = 1;

    // Add counter suffix if name already exists
    while (usedNames.has(finalName)) {
      finalName = `${baseName}${counter}`;
      counter++;
    }

    usedNames.add(finalName);
    return finalName;
  }

  /**
   * Sanitize string to be a valid JavaScript property name
   */
  private sanitizePropertyName(str: string): string {
    const original = str;
    // Remove or replace invalid characters, then convert to camelCase
    let sanitized = str
      .replace(/[()]/g, '') // Remove parentheses
      .replace(/[^a-zA-Z0-9\s]+/g, ' ') // Replace special chars with spaces
      .trim();
    
    // Convert to camelCase using existing method
    sanitized = this.toCamelCase(sanitized);

    logger.debug(`Sanitizing property name: "${original}" -> "${sanitized}"`);

    // Ensure doesn't start with a number
    if (/^[0-9]/.test(sanitized)) {
      logger.warn(`Property name starts with number: "${sanitized}" -> "_${sanitized}"`);
      sanitized = `_${sanitized}`;
    }

    // Ensure not empty
    if (!sanitized) {
      sanitized = 'element';
    }

    return sanitized;
  }

  /**
   * Generate element description
   */
  private generateElementDescription(element: DOMElement): string {
    const parts: string[] = [];

    if (element.role) {
      parts.push(`${element.role}`);
    }

    if (element.textContent && element.textContent.length < 100) {
      parts.push(`with text "${element.textContent}"`);
    }

    if (element.ariaLabel) {
      parts.push(`labeled "${element.ariaLabel}"`);
    }

    return parts.length > 0 ? parts.join(' ') : `${element.tagName} element`;
  }

  /**
   * Generate class name from URL
   */
  private generateClassName(url: string): string {
    try {
      const urlObj = new URL(url);
      const hostname = urlObj.hostname.replace(/^www\./, '');
      const pathname = urlObj.pathname.replace(/^\/|\/$/g, '');

      if (pathname) {
        return this.toPascalCase(`${pathname}Page`);
      }

      return this.toPascalCase(`${hostname.split('.')[0]}Page`);
    } catch {
      return 'WebPage';
    }
  }

  // Utility methods

  private toCamelCase(str: string): string {
    return str
      .replace(/[^a-zA-Z0-9]+(.)/g, (_, chr) => chr.toUpperCase())
      .replace(/^[A-Z]/, (chr) => chr.toLowerCase());
  }

  private toPascalCase(str: string): string {
    const camel = this.toCamelCase(str);
    return camel.charAt(0).toUpperCase() + camel.slice(1);
  }

  private toKebabCase(str: string): string {
    return str
      .replace(/([a-z])([A-Z])/g, '$1-$2')
      .replace(/[\s_]+/g, '-')
      .toLowerCase();
  }
}
