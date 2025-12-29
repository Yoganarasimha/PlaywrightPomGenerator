import type { Page } from 'playwright';
import type {
  DOMElement,
  LocatorConfig,
  AriaRole,
  LocatorValidationResult,
} from '../utils/types.js';
import { LocatorStrategy } from '../utils/types.js';
import { logger } from '../utils/logger.js';

/**
 * LocatorStrategyAnalyzer
 * Follows Single Responsibility Principle - analyzes and determines optimal locator strategies
 * Implements Interface Segregation Principle - focused interface for locator analysis
 */
export class LocatorStrategyAnalyzer {
  private page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * Analyzes an element and returns the best locator strategy with uniqueness validation
   * Follows Playwright best practices: Custom TestId > Role > Label > Placeholder > Text > TestId > CSS
   */
  public async analyzeElement(element: DOMElement, customTestIdAttribute?: string): Promise<LocatorConfig> {
    logger.debug(`Analyzing element: ${element.tagName}`, {
      id: element.id,
      role: element.role,
      customTestId: customTestIdAttribute,
    });

    // If custom testId attribute is set, try it first
    if (customTestIdAttribute) {
      const customTestIdLocator = await this.tryCustomTestIdLocator(element, customTestIdAttribute);
      if (customTestIdLocator && customTestIdLocator.isUnique) {
        logger.debug(`Found unique locator using custom testId attribute ${customTestIdAttribute}`, {
          value: customTestIdLocator.value,
          confidence: customTestIdLocator.confidence,
        });
        return customTestIdLocator;
      }
    }

    // Try strategies in order of preference (Playwright best practices)
    const strategies = [
      () => this.tryRoleLocator(element),
      () => this.tryLabelLocator(element),
      () => this.tryPlaceholderLocator(element),
      () => this.tryTextLocator(element),
      () => this.tryAltTextLocator(element),
      () => this.tryTitleLocator(element),
      () => this.tryTestIdLocator(element),
      () => this.tryCssLocator(element),
    ];

    for (const strategy of strategies) {
      const locator = await strategy();
      if (locator && locator.isUnique) {
        logger.debug(`Found unique locator using ${locator.strategy}`, {
          value: locator.value,
          confidence: locator.confidence,
        });
        return locator;
      }
    }

    // Fallback to CSS with high specificity
    logger.warn(`No unique locator found for element, using CSS fallback`, {
      tagName: element.tagName,
      id: element.id,
    });
    return this.buildFallbackCssLocator(element);
  }

  /**
   * Try role-based locator (highest priority per Playwright recommendations)
   */
  private async tryRoleLocator(element: DOMElement): Promise<LocatorConfig | null> {
    if (!element.role) return null;

    const role = element.role as AriaRole;
    
    // Try role with name (aria-label or text content)
    if (element.ariaLabel) {
      const locatorString = `role=${role} name="${element.ariaLabel}"`;
      const validation = await this.validateLocator(locatorString, 'role');
      
      if (validation.isUnique) {
        return {
          strategy: LocatorStrategy.ROLE,
          value: locatorString,
          role,
          name: element.ariaLabel,
          exact: true,
          isUnique: true,
          confidence: 95,
        };
      }
    }

    // Try role with text content for clickable elements
    if (element.textContent && element.isInteractive) {
      const text = this.normalizeText(element.textContent);
      if (text.length > 0 && text.length < 100) {
        const locatorString = `role=${role} name="${text}"`;
        const validation = await this.validateLocator(locatorString, 'role');
        
        if (validation.isUnique) {
          return {
            strategy: LocatorStrategy.ROLE,
            value: locatorString,
            role,
            name: text,
            exact: true,
            isUnique: true,
            confidence: 90,
          };
        }
      }
    }

    // Try role alone (less specific)
    const roleOnlyString = `role=${role}`;
    const validation = await this.validateLocator(roleOnlyString, 'role');
    
    if (validation.isUnique) {
      return {
        strategy: LocatorStrategy.ROLE,
        value: roleOnlyString,
        role,
        isUnique: true,
        confidence: 70,
      };
    }

    return null;
  }

  /**
   * Try label-based locator (for form elements)
   */
  private async tryLabelLocator(element: DOMElement): Promise<LocatorConfig | null> {
    const labelText = element.attributes['aria-labelledby'] || element.ariaLabel;
    if (!labelText) return null;

    const locatorString = `label="${labelText}"`;
    const validation = await this.validateLocator(locatorString, 'label');

    if (validation.isUnique) {
      return {
        strategy: LocatorStrategy.LABEL,
        value: locatorString,
        exact: true,
        isUnique: true,
        confidence: 85,
      };
    }

    return null;
  }

  /**
   * Try placeholder-based locator (for inputs)
   */
  private async tryPlaceholderLocator(element: DOMElement): Promise<LocatorConfig | null> {
    if (!element.placeholder) return null;

    const locatorString = `placeholder="${element.placeholder}"`;
    const validation = await this.validateLocator(locatorString, 'placeholder');

    if (validation.isUnique) {
      return {
        strategy: LocatorStrategy.PLACEHOLDER,
        value: locatorString,
        exact: true,
        isUnique: true,
        confidence: 80,
      };
    }

    return null;
  }

  /**
   * Try text-based locator
   */
  private async tryTextLocator(element: DOMElement): Promise<LocatorConfig | null> {
    if (!element.textContent) return null;

    const text = this.normalizeText(element.textContent);
    if (text.length === 0 || text.length > 100) return null;

    // Check for substring conflicts
    const hasSubstringConflict = await this.checkSubstringConflict(text);
    if (hasSubstringConflict) {
      logger.debug(`Text "${text}" has substring conflicts, trying exact match`);
    }

    const locatorString = `text="${text}"`;
    const validation = await this.validateLocator(locatorString, 'text');

    if (validation.isUnique) {
      return {
        strategy: LocatorStrategy.TEXT,
        value: locatorString,
        exact: true,
        isUnique: true,
        confidence: 75,
      };
    }

    return null;
  }

  /**
   * Try alt text locator (for images)
   */
  private async tryAltTextLocator(element: DOMElement): Promise<LocatorConfig | null> {
    if (!element.alt || element.tagName.toLowerCase() !== 'img') return null;

    const locatorString = `alt="${element.alt}"`;
    const validation = await this.validateLocator(locatorString, 'altText');

    if (validation.isUnique) {
      return {
        strategy: LocatorStrategy.ALT_TEXT,
        value: locatorString,
        exact: true,
        isUnique: true,
        confidence: 85,
      };
    }

    return null;
  }

  /**
   * Try title attribute locator
   */
  private async tryTitleLocator(element: DOMElement): Promise<LocatorConfig | null> {
    if (!element.title) return null;

    const locatorString = `title="${element.title}"`;
    const validation = await this.validateLocator(locatorString, 'title');

    if (validation.isUnique) {
      return {
        strategy: LocatorStrategy.TITLE,
        value: locatorString,
        exact: true,
        isUnique: true,
        confidence: 70,
      };
    }

    return null;
  }

  /**
   * Try custom testId attribute locator (user-selected attribute)
   */
  private async tryCustomTestIdLocator(
    element: DOMElement,
    customAttribute: string
  ): Promise<LocatorConfig | null> {
    const attributeValue = element.attributes?.[customAttribute];
    if (!attributeValue) return null;

    // Use getByTestId if it will be configured in the page object
    const locatorString = `testid="${attributeValue}"`;
    const validation = await this.validateLocator(locatorString, 'testid');

    if (validation.isUnique) {
      return {
        strategy: LocatorStrategy.TEST_ID,
        value: locatorString,
        isUnique: true,
        confidence: 95, // Higher confidence for custom testId
      };
    }

    return null;
  }

  /**
   * Try test-id locator (data-testid)
   */
  private async tryTestIdLocator(element: DOMElement): Promise<LocatorConfig | null> {
    if (!element.testId) return null;

    const locatorString = `testid="${element.testId}"`;
    const validation = await this.validateLocator(locatorString, 'testId');

    if (validation.isUnique) {
      return {
        strategy: LocatorStrategy.TEST_ID,
        value: locatorString,
        exact: true,
        isUnique: true,
        confidence: 90, // Test IDs are usually unique and stable
      };
    }

    return null;
  }

  /**
   * Try CSS selector locator (lower priority)
   */
  private async tryCssLocator(element: DOMElement): Promise<LocatorConfig | null> {
    if (!element.cssSelector) return null;

    const validation = await this.validateCssSelector(element.cssSelector);

    if (validation.isUnique) {
      return {
        strategy: LocatorStrategy.CSS,
        value: element.cssSelector,
        isUnique: true,
        confidence: 60,
      };
    }

    return null;
  }

  /**
   * Build a fallback CSS locator with high specificity
   */
  private buildFallbackCssLocator(element: DOMElement): LocatorConfig {
    let selector = element.tagName.toLowerCase();

    if (element.id) {
      // IDs starting with digits are invalid in CSS selectors, use attribute selector
      selector = /^\d/.test(element.id) ? `[id="${element.id}"]` : `#${element.id}`;
    } else if (element.className) {
      const classes = element.className.split(' ').filter(c => c.trim());
      if (classes.length > 0) {
        selector += `.${classes.join('.')}`;
      }
    }

    // Add attribute selectors for more specificity
    if (element.attributes['name']) {
      selector += `[name="${element.attributes['name']}"]`;
    }
    if (element.attributes['type']) {
      selector += `[type="${element.attributes['type']}"]`;
    }

    return {
      strategy: LocatorStrategy.CSS,
      value: selector,
      isUnique: false, // We couldn't verify uniqueness
      confidence: 40,
    };
  }

  /**
   * Validate if a locator is unique on the page
   */
  private async validateLocator(
    locatorString: string,
    type: string
  ): Promise<LocatorValidationResult> {
    try {
      let locator;

      switch (type) {
        case 'role': {
          const match = locatorString.match(/role=(\w+)(?:\s+name="([^"]+)")?/);
          if (match) {
            const role = match[1] as AriaRole;
            const name = match[2];
            locator = name
              ? this.page.getByRole(role, { name, exact: true })
              : this.page.getByRole(role);
          }
          break;
        }
        case 'label': {
          const match = locatorString.match(/label="([^"]+)"/);
          if (match && match[1]) {
            locator = this.page.getByLabel(match[1], { exact: true });
          }
          break;
        }
        case 'placeholder': {
          const match = locatorString.match(/placeholder="([^"]+)"/);
          if (match && match[1]) {
            locator = this.page.getByPlaceholder(match[1], { exact: true });
          }
          break;
        }
        case 'text': {
          const match = locatorString.match(/text="([^"]+)"/);
          if (match && match[1]) {
            locator = this.page.getByText(match[1], { exact: true });
          }
          break;
        }
        case 'altText': {
          const match = locatorString.match(/alt="([^"]+)"/);
          if (match && match[1]) {
            locator = this.page.getByAltText(match[1], { exact: true });
          }
          break;
        }
        case 'title': {
          const match = locatorString.match(/title="([^"]+)"/);
          if (match && match[1]) {
            locator = this.page.getByTitle(match[1], { exact: true });
          }
          break;
        }
        case 'testId': {
          const match = locatorString.match(/testid="([^"]+)"/);
          if (match && match[1]) {
            locator = this.page.getByTestId(match[1]);
          }
          break;
        }
      }

      if (!locator) {
        return { isUnique: false, count: 0 };
      }

      const count = await locator.count();
      return {
        isUnique: count === 1,
        count,
      };
    } catch (error) {
      logger.error('Error validating locator', error, { locatorString, type });
      return { isUnique: false, count: 0 };
    }
  }

  /**
   * Validate CSS selector uniqueness
   */
  private async validateCssSelector(selector: string): Promise<LocatorValidationResult> {
    try {
      const locator = this.page.locator(selector);
      const count = await locator.count();
      return {
        isUnique: count === 1,
        count,
      };
    } catch (error) {
      logger.error('Error validating CSS selector', error, { selector });
      return { isUnique: false, count: 0 };
    }
  }

  /**
   * Check if text appears as substring in other elements (to avoid strict mode violations)
   */
  private async checkSubstringConflict(text: string): Promise<boolean> {
    try {
      // Check if this text appears in multiple places
      const exactMatches = await this.page.getByText(text, { exact: true }).count();
      const partialMatches = await this.page.getByText(text, { exact: false }).count();

      // If partial matches > exact matches, there are substring conflicts
      return partialMatches > exactMatches;
    } catch (error) {
      logger.error('Error checking substring conflict', error, { text });
      return true; // Assume conflict on error
    }
  }

  /**
   * Normalize text content for locator use
   */
  private normalizeText(text: string): string {
    return text
      .trim()
      .replace(/\s+/g, ' ') // Normalize whitespace
      .replace(/\n/g, ' ');
  }
}
