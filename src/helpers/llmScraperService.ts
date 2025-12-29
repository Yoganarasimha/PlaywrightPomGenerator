import type { Page } from 'playwright';
import type { DOMElement, PageObjectElement, ScraperConfig } from '../utils/types.js';
import { logger } from '../utils/logger.js';

/**
 * LLMScraperService
 * Uses LLM to intelligently analyze the page and suggest what to scrape
 * Follows Single Responsibility Principle - handles only LLM-based analysis
 */
export class LLMScraperService {
  private page: Page;
  private config: ScraperConfig;
  private apiKey: string;
  private provider: 'openai' | 'anthropic' | 'local';

  constructor(page: Page, config: ScraperConfig) {
    this.page = page;
    this.config = config;
    this.apiKey = process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY || '';
    this.provider = this.detectProvider();
  }

  private detectProvider(): 'openai' | 'anthropic' | 'local' {
    if (process.env.OPENAI_API_KEY) return 'openai';
    if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
    return 'local';
  }

  /**
   * Analyze page using LLM to identify important elements
   */
  public async analyzePage(): Promise<{
    importantSelectors: string[];
    pageDescription: string;
    suggestedElements: Array<{
      selector: string;
      name: string;
      description: string;
      importance: number;
    }>;
  }> {
    logger.info('Starting LLM-based page analysis');

    try {
      // Get page structure
      const pageStructure = await this.getPageStructure();
      
      // Get page screenshot for visual analysis
      const screenshotBuffer = await this.page.screenshot({ 
        fullPage: false 
      });
      const screenshot = screenshotBuffer.toString('base64');

      // Analyze with LLM
      const analysis = await this.callLLM(pageStructure, screenshot);
      
      logger.info('LLM analysis completed', {
        suggestedElements: analysis.suggestedElements.length,
      });

      return analysis;
    } catch (error) {
      logger.error('Error in LLM analysis', error);
      // Return empty analysis if LLM fails
      return {
        importantSelectors: [],
        pageDescription: '',
        suggestedElements: [],
      };
    }
  }

  /**
   * Get simplified page structure for LLM analysis
   */
  private async getPageStructure(): Promise<string> {
    return await this.page.evaluate(() => {
      const getElementInfo = (element: Element, depth: number = 0): string => {
        if (depth > 3) return ''; // Limit depth for token efficiency

        const tag = element.tagName.toLowerCase();
        // IDs starting with digits are invalid in CSS selectors, use attribute selector
        const id = element.id ? (/^\d/.test(element.id) ? `[id="${element.id}"]` : `#${element.id}`) : '';
        const classes = element.className ? `.${Array.from(element.classList).join('.')}` : '';
        const text = element.textContent?.trim().substring(0, 50) || '';
        const role = element.getAttribute('role') || '';
        const ariaLabel = element.getAttribute('aria-label') || '';

        const indent = '  '.repeat(depth);
        let info = `${indent}<${tag}${id}${classes}`;
        
        if (role) info += ` role="${role}"`;
        if (ariaLabel) info += ` aria-label="${ariaLabel}"`;
        if (text && text.length > 0 && text.length < 30) info += ` text="${text}"`;
        info += '>\n';

        // Only traverse first few children of each element
        const children = Array.from(element.children).slice(0, 5);
        children.forEach(child => {
          info += getElementInfo(child, depth + 1);
        });

        return info;
      };

      return getElementInfo(document.body);
    });
  }

  /**
   * Call LLM API to analyze the page
   */
  private async callLLM(
    pageStructure: string,
    screenshot: string
  ): Promise<{
    importantSelectors: string[];
    pageDescription: string;
    suggestedElements: Array<{
      selector: string;
      name: string;
      description: string;
      importance: number;
    }>;
  }> {
    const prompt = this.buildAnalysisPrompt(pageStructure);

    if (this.provider === 'openai') {
      return await this.callOpenAI(prompt, screenshot);
    } else if (this.provider === 'anthropic') {
      return await this.callAnthropic(prompt, screenshot);
    } else {
      return await this.callLocalLLM(prompt);
    }
  }

  private buildAnalysisPrompt(pageStructure: string): string {
    return `You are analyzing a web page to help create Playwright test automation.

Page Structure:
\`\`\`html
${pageStructure.substring(0, 4000)}
\`\`\`

Please analyze this page and provide:
1. A brief description of what this page is for (1-2 sentences)
2. The most important interactive elements that should be included in a page object
3. For each important element, provide:
   - A CSS selector or text identifier
   - A suggested camelCase property name
   - A brief description
   - An importance score (1-100)

Focus on:
- Buttons, links, and form inputs
- Navigation elements
- Main content areas
- Interactive widgets

Avoid:
- Decorative elements
- Footers with generic links
- Advertisement containers
- Analytics/tracking elements

Return your response in this JSON format:
{
  "pageDescription": "brief description",
  "importantSelectors": ["selector1", "selector2"],
  "suggestedElements": [
    {
      "selector": "CSS selector or text",
      "name": "camelCaseName",
      "description": "what this element does",
      "importance": 95
    }
  ]
}`;
  }

  private async callOpenAI(prompt: string, screenshot: string): Promise<any> {
    if (!this.apiKey) {
      logger.warn('No OpenAI API key found, skipping LLM analysis');
      return this.getEmptyAnalysis();
    }

    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o',
          messages: [
            {
              role: 'system',
              content: 'You are a test automation expert helping to identify important UI elements for page object models.',
            },
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                {
                  type: 'image_url',
                  image_url: {
                    url: `data:image/png;base64,${screenshot}`,
                  },
                },
              ],
            },
          ],
          response_format: { type: 'json_object' },
          max_tokens: 2000,
        }),
      });

      const data = await response.json();
      
      if (!response.ok) {
        logger.error('OpenAI API error', data);
        return this.getEmptyAnalysis();
      }

      const result = JSON.parse(data.choices[0].message.content);
      return result;
    } catch (error) {
      logger.error('Error calling OpenAI API', error);
      return this.getEmptyAnalysis();
    }
  }

  private async callAnthropic(prompt: string, screenshot: string): Promise<any> {
    if (!this.apiKey) {
      logger.warn('No Anthropic API key found, skipping LLM analysis');
      return this.getEmptyAnalysis();
    }

    try {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-3-5-sonnet-20241022',
          max_tokens: 2000,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'image',
                  source: {
                    type: 'base64',
                    media_type: 'image/png',
                    data: screenshot,
                  },
                },
                {
                  type: 'text',
                  text: prompt,
                },
              ],
            },
          ],
        }),
      });

      const data = await response.json();
      
      if (!response.ok) {
        logger.error('Anthropic API error', data);
        return this.getEmptyAnalysis();
      }

      const result = JSON.parse(data.content[0].text);
      return result;
    } catch (error) {
      logger.error('Error calling Anthropic API', error);
      return this.getEmptyAnalysis();
    }
  }

  private async callLocalLLM(prompt: string): Promise<any> {
    logger.info('No LLM API key configured, using rule-based analysis');
    return this.getEmptyAnalysis();
  }

  private getEmptyAnalysis() {
    return {
      importantSelectors: [],
      pageDescription: 'Page analysis not available without LLM API key',
      suggestedElements: [],
    };
  }

  /**
   * Filter elements based on LLM suggestions
   */
  public filterElementsByLLMSuggestions(
    elements: DOMElement[],
    suggestions: Array<{ selector: string; importance: number }>
  ): DOMElement[] {
    if (suggestions.length === 0) {
      return elements; // No filtering if no suggestions
    }

    logger.info(`Filtering ${elements.length} elements based on LLM suggestions`);

    // Create a set of important selectors
    const importantSelectors = new Set(
      suggestions
        .filter(s => s.importance > 70)
        .map(s => s.selector.toLowerCase())
    );

    // Filter elements that match important selectors
    const filtered = elements.filter(element => {
      // Check if element matches any important selector
      const cssSelector = element.cssSelector?.toLowerCase() || '';
      const id = element.id?.toLowerCase() || '';
      const text = element.textContent?.toLowerCase() || '';
      
      return Array.from(importantSelectors).some(selector => 
        cssSelector.includes(selector) ||
        id.includes(selector) ||
        text.includes(selector) ||
        element.isInteractive // Always keep interactive elements
      );
    });

    logger.info(`Filtered to ${filtered.length} elements based on LLM importance`);
    return filtered.length > 0 ? filtered : elements; // Return original if filter too aggressive
  }

  /**
   * Enhance element naming using LLM suggestions
   */
  public enhanceElementName(
    element: DOMElement,
    suggestions: Array<{ selector: string; name: string; description: string }>
  ): { name?: string; description?: string } {
    // Find matching suggestion
    const match = suggestions.find(s => {
      const selector = s.selector.toLowerCase();
      const cssSelector = element.cssSelector?.toLowerCase() || '';
      const text = element.textContent?.toLowerCase() || '';
      
      return cssSelector.includes(selector) || text.includes(selector);
    });

    return match ? { name: match.name, description: match.description } : {};
  }
}
