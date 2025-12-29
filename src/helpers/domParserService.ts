import type { Page } from 'playwright';
import type { DOMElement, AriaRole, ScraperConfig } from '../utils/types.js';
import { logger } from '../utils/logger.js';

/**
 * DOMParserService
 * Follows Single Responsibility Principle - handles only DOM parsing and element extraction
 * Dependency Inversion Principle - depends on abstraction (Page interface)
 */
export class DOMParserService {
  private page: Page;
  private config: ScraperConfig;

  // Interactive element types that users can interact with
  private readonly INTERACTIVE_TAGS = new Set([
    'a',
    'button',
    'input',
    'select',
    'textarea',
    'label',
    'option',
    'video',
    'audio',
    'details',
    'summary',
  ]);

  // Tag to ARIA role mapping (implicit roles)
  private readonly TAG_TO_ROLE_MAP: Record<string, AriaRole> = {
    a: 'link',
    button: 'button',
    input: 'textbox', // Can vary by type
    select: 'combobox',
    textarea: 'textbox',
    img: 'img',
    h1: 'heading',
    h2: 'heading',
    h3: 'heading',
    h4: 'heading',
    h5: 'heading',
    h6: 'heading',
    nav: 'navigation',
    main: 'main',
    header: 'banner',
    footer: 'contentinfo',
    aside: 'complementary',
    section: 'region',
    article: 'article',
    form: 'form',
    dialog: 'dialog',
    table: 'table',
    ul: 'list',
    ol: 'list',
    li: 'listitem',
    checkbox: 'checkbox',
    radio: 'radio',
    search: 'search',
  };

  // Input type to role mapping
  private readonly INPUT_TYPE_TO_ROLE: Record<string, AriaRole> = {
    button: 'button',
    checkbox: 'checkbox',
    radio: 'radio',
    search: 'searchbox',
    email: 'textbox',
    tel: 'textbox',
    text: 'textbox',
    password: 'textbox',
    number: 'spinbutton',
    range: 'slider',
  };

  constructor(page: Page, config: ScraperConfig) {
    this.page = page;
    this.config = config;
  }

  /**
   * Parse the entire DOM and extract all relevant elements
   */
  public async parsePage(): Promise<DOMElement[]> {
    logger.info('Starting DOM parsing', { url: this.config.url });

    try {
      // Skip the networkidle wait since we're in interactive mode
      logger.info('Starting element extraction from page...');

      // Extract elements using page evaluation
      const elements = await this.page.evaluate(
        ({ includeNonInteractive, maxDepth, excludeSelectors }) => {
          console.log('DOM Parser: Starting evaluation inside browser context');
          console.log('DOM Parser: includeNonInteractive=', includeNonInteractive);
          console.log('DOM Parser: maxDepth=', maxDepth);
          
          const interactiveTags = new Set([
            'a',
            'button',
            'input',
            'select',
            'textarea',
            'label',
            'option',
            'video',
            'audio',
            'details',
            'summary',
          ]);

          const shouldExclude = (element: Element): boolean => {
            if (!excludeSelectors || excludeSelectors.length === 0) return false;
            return excludeSelectors.some((selector) => {
              try {
                return element.matches(selector);
              } catch (e) {
                return false;
              }
            });
          };

          const isInteractive = (element: Element): boolean => {
            const tagName = element.tagName.toLowerCase();
            if (interactiveTags.has(tagName)) return true;
            
            // Check for various interactive indicators
            const hasClickHandler = element.hasAttribute('onclick') || 
                                   element.hasAttribute('@click') ||
                                   element.getAttribute('ng-click') !== null;
            
            const hasTabIndex = element.hasAttribute('tabindex') && element.getAttribute('tabindex') !== '-1';
            const hasRole = element.hasAttribute('role');
            
            // Check for common interactive class patterns
            const className = element.className || '';
            const hasInteractiveClass = typeof className === 'string' && (
              className.includes('btn') ||
              className.includes('button') ||
              className.includes('click') ||
              className.includes('link') ||
              className.includes('nav') ||
              className.includes('menu') ||
              className.includes('card') ||
              className.includes('item')
            );
            
            // Check for cursor pointer style (often indicates clickable)
            const computedStyle = window.getComputedStyle(element);
            const hasCursorPointer = computedStyle.cursor === 'pointer';
            
            // Check for data attributes that suggest interactivity
            const hasDataAttributes = element.hasAttribute('data-id') ||
                                     element.hasAttribute('data-value') ||
                                     element.hasAttribute('data-link') ||
                                     element.hasAttribute('data-href');
            
            return hasClickHandler || hasTabIndex || hasRole || hasInteractiveClass || 
                   hasCursorPointer || hasDataAttributes;
          };

          const generateCssSelector = (element: Element): string => {
            // Helper to create valid ID selector
            const getIdSelector = (id: string): string => {
              // IDs starting with digits are invalid in CSS selectors, use attribute selector
              // Also escape special characters that could appear in IDs
              return /^\d/.test(id) ? `[id="${id}"]` : `#${CSS.escape(id)}`;
            };

            if (element.id) return getIdSelector(element.id);

            const path: string[] = [];
            let current: Element | null = element;

            while (current && current !== document.body) {
              let selector = current.tagName.toLowerCase();

              if (current.id) {
                // Use attribute selector for invalid IDs to ensure the full path is valid
                selector = getIdSelector(current.id);
                path.unshift(selector);
                break;
              }

              if (current.className) {
                const classes = Array.from(current.classList)
                  .filter((c) => c.trim())
                  .join('.');
                if (classes) {
                  selector += `.${classes}`;
                }
              }

              // Add nth-child if needed for uniqueness
              const parent = current.parentElement;
              if (parent) {
                const siblings = Array.from(parent.children).filter(
                  (sibling) => sibling.tagName === current!.tagName
                );
                if (siblings.length > 1) {
                  const index = siblings.indexOf(current) + 1;
                  selector += `:nth-child(${index})`;
                }
              }

              path.unshift(selector);
              current = current.parentElement;
            }

            return path.join(' > ');
          };

          const generateXPath = (element: Element): string => {
            if (element.id) return `//*[@id="${element.id}"]`;

            const path: string[] = [];
            let current: Element | null = element;

            while (current && current !== document.body) {
              let index = 1;
              let sibling: Element | null = current.previousElementSibling;

              while (sibling) {
                if (sibling.tagName === current.tagName) {
                  index++;
                }
                sibling = sibling.previousElementSibling;
              }

              const tagName = current.tagName.toLowerCase();
              const pathPart = index > 1 ? `${tagName}[${index}]` : tagName;
              path.unshift(pathPart);

              current = current.parentElement;
            }

            return `/${path.join('/')}`;
          };

          const extractElementData = (
            element: Element,
            depth: number = 0
          ): any => {
            // Don't check maxDepth - traverse everything
            if (shouldExclude(element)) return null;

            const interactive = isInteractive(element);
            
            const textContent = element.textContent?.trim() || '';
            const hasAriaLabel = element.getAttribute('aria-label');
            const hasId = element.id;
            const hasRole = element.getAttribute('role');
            const hasPlaceholder = (element as HTMLInputElement).placeholder;
            const hasAlt = (element as HTMLImageElement).alt;
            const hasTitle = element.getAttribute('title');
            
            // Get element's own text (not including children)
            const ownText = Array.from(element.childNodes)
              .filter(node => node.nodeType === Node.TEXT_NODE)
              .map(node => node.textContent?.trim())
              .filter(text => text && text.length > 0)
              .join(' ');
            
            const hasVisibleText = ownText.length > 0 && ownText.length < 500;
            
            // Include element if it has ANY meaningful attribute or content
            const shouldInclude = interactive || 
                                 hasVisibleText ||
                                 hasAriaLabel || 
                                 hasId ||
                                 hasRole ||
                                 hasPlaceholder ||
                                 hasAlt ||
                                 hasTitle ||
                                 includeNonInteractive;
            
            if (!shouldInclude) return null;

            const attributes: Record<string, string> = {};
            Array.from(element.attributes).forEach((attr) => {
              attributes[attr.name] = attr.value;
            });

            return {
              tagName: element.tagName.toLowerCase(),
              id: element.id || undefined,
              className: element.className || undefined,
              textContent: ownText || textContent.substring(0, 500) || undefined,
              attributes,
              role: (element.getAttribute('role') as any) || undefined,
              ariaLabel: element.getAttribute('aria-label') || undefined,
              placeholder: (element as HTMLInputElement).placeholder || undefined,
              alt: (element as HTMLImageElement).alt || undefined,
              title: element.getAttribute('title') || undefined,
              testId: element.getAttribute('data-testid') || 
                       element.getAttribute('data-test-id') || 
                       element.getAttribute('data-test') || undefined,
              xpath: generateXPath(element),
              cssSelector: generateCssSelector(element),
              isInteractive: interactive,
            };
          };

          const walkDOM = (
            root: Element,
            depth: number = 0
          ): any[] => {
            const elements: any[] = [];
            
            // Extract data for current element
            const elementData = extractElementData(root, depth);
            if (elementData) {
              elements.push(elementData);
            }

            // Recursively traverse ALL children
            const children = Array.from(root.children);
            children.forEach((child) => {
              const childElements = walkDOM(child, depth + 1);
              elements.push(...childElements);
            });

            return elements;
          };

          // Start from body and recursively traverse ALL nodes
          console.log('DOM Parser: About to walk DOM from document.body');
          console.log('DOM Parser: Total children in body:', document.body.children.length);
          
          const result = walkDOM(document.body);
          
          console.log('DOM Parser: Found', result.length, 'elements');
          console.log('DOM Parser: First 5 elements:', result.slice(0, 5).map(e => ({
            tag: e.tagName, 
            id: e.id, 
            text: e.textContent?.substring(0, 30),
            interactive: e.isInteractive
          })));
          
          return result;
        },
        {
          includeNonInteractive: this.config.includeNonInteractive ?? true, // Default to true for comprehensive scraping
          maxDepth: this.config.maxDepth ?? 999, // Effectively unlimited
          excludeSelectors: this.config.excludeSelectors ?? [],
        }
      );

      logger.info(`Raw elements extracted: ${elements.length}`);

      // Enrich elements with proper role information
      const enrichedElements = elements.map((el) => this.enrichElement(el));

      logger.info(`Parsed ${enrichedElements.length} elements from page`);
      return enrichedElements.filter((el): el is DOMElement => el !== null);
    } catch (error) {
      logger.error('Error parsing page DOM', error);
      throw error;
    }
  }

  /**
   * Enrich element data with inferred roles and metadata
   */
  private enrichElement(elementData: any): DOMElement | null {
    if (!elementData) return null;

    // Determine role if not explicitly set
    let role: AriaRole | undefined = elementData.role;

    if (!role) {
      // Try to infer from tag name
      const tagName = elementData.tagName.toLowerCase();

      if (tagName === 'input') {
        const inputType = elementData.attributes['type'] || 'text';
        role = this.INPUT_TYPE_TO_ROLE[inputType] || 'textbox';
      } else {
        role = this.TAG_TO_ROLE_MAP[tagName];
      }
    }

    return {
      ...elementData,
      role,
      isInteractive:
        elementData.isInteractive ||
        this.INTERACTIVE_TAGS.has(elementData.tagName.toLowerCase()),
    };
  }

  /**
   * Filter elements by specific criteria
   */
  public filterElements(
    elements: DOMElement[],
    filter: {
      interactive?: boolean;
      hasText?: boolean;
      hasRole?: boolean;
      tagNames?: string[];
    }
  ): DOMElement[] {
    return elements.filter((element) => {
      if (filter.interactive !== undefined && element.isInteractive !== filter.interactive) {
        return false;
      }
      if (filter.hasText && !element.textContent) {
        return false;
      }
      if (filter.hasRole && !element.role) {
        return false;
      }
      if (filter.tagNames && !filter.tagNames.includes(element.tagName)) {
        return false;
      }
      return true;
    });
  }

  /**
   * Get statistics about parsed elements
   */
  public getElementStats(elements: DOMElement[]): {
    total: number;
    interactive: number;
    withRole: number;
    withTestId: number;
    byTag: Record<string, number>;
  } {
    const stats = {
      total: elements.length,
      interactive: 0,
      withRole: 0,
      withTestId: 0,
      byTag: {} as Record<string, number>,
    };

    for (const element of elements) {
      if (element.isInteractive) stats.interactive++;
      if (element.role) stats.withRole++;
      if (element.testId) stats.withTestId++;

      stats.byTag[element.tagName] = (stats.byTag[element.tagName] || 0) + 1;
    }

    return stats;
  }
}
