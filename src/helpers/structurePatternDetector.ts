import type { Page } from 'playwright';
import type { DOMElement } from '../utils/types.js';
import { logger } from '../utils/logger.js';

/**
 * Pattern types for structured data
 */
export enum StructurePattern {
  TABLE = 'table',
  LIST = 'list',
  ACCORDION = 'accordion',
  TABS = 'tabs',
  GRID = 'grid',
  CAROUSEL = 'carousel',
  MENU = 'menu',
  TREE = 'tree',
}

/**
 * Detected structure information
 */
export interface DetectedStructure {
  pattern: StructurePattern;
  containerElement: DOMElement;
  itemElements: DOMElement[];
  containerSelector: string;
  itemSelector: string;
  name: string;
  description: string;
}

/**
 * StructurePatternDetector
 * Detects repeating patterns like tables, lists, accordions, etc.
 * Follows Single Responsibility Principle
 */
export class StructurePatternDetector {
  private page: Page;
  private minRepetitions = 2; // Minimum items to consider a pattern

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * Helper function to safely get className as a string
   * Handles SVGAnimatedString for SVG elements
   */
  private getClassNameAsString(element: DOMElement): string {
    if (!element.className) return '';
    
    // className can be a string or SVGAnimatedString object
    if (typeof element.className === 'string') {
      return element.className;
    }
    
    // Handle SVGAnimatedString or other object types
    return String(element.className);
  }

  /**
   * Detect all structure patterns in the given elements
   */
  public async detectPatterns(elements: DOMElement[]): Promise<DetectedStructure[]> {
    logger.info('Detecting structure patterns in elements');
    
    const structures: DetectedStructure[] = [];

    // Detect tables
    structures.push(...this.detectTables(elements));
    
    // Detect lists
    structures.push(...this.detectLists(elements));
    
    // Detect accordions
    structures.push(...this.detectAccordions(elements));
    
    // Detect tabs
    structures.push(...this.detectTabs(elements));
    
    // Detect grids
    structures.push(...this.detectGrids(elements));
    
    // Detect carousels
    structures.push(...this.detectCarousels(elements));
    
    // Detect menus
    structures.push(...this.detectMenus(elements));

    // Deduplicate structure names
    this.deduplicateStructureNames(structures);

    logger.info(`Detected ${structures.length} structural patterns`);
    return structures;
  }

  /**
   * Deduplicate structure names by adding numeric suffixes
   */
  private deduplicateStructureNames(structures: DetectedStructure[]): void {
    const nameCounts = new Map<string, number>();
    
    for (const structure of structures) {
      const baseName = structure.name;
      
      if (nameCounts.has(baseName)) {
        // Name already exists, add suffix
        const count = nameCounts.get(baseName)! + 1;
        nameCounts.set(baseName, count);
        structure.name = `${baseName}${count}`;
      } else {
        // First occurrence
        nameCounts.set(baseName, 1);
      }
    }
  }

  /**
   * Detect HTML tables and data tables
   */
  private detectTables(elements: DOMElement[]): DetectedStructure[] {
    const structures: DetectedStructure[] = [];
    
    const tableElements = elements.filter(el => 
      el.tagName === 'table' || el.role === 'table'
    );

    for (const table of tableElements) {
      // Find rows
      const rows = elements.filter(el => 
        (el.tagName === 'tr' || el.role === 'row') &&
        el.cssSelector?.includes(table.cssSelector || '')
      );

      if (rows.length >= this.minRepetitions) {
        structures.push({
          pattern: StructurePattern.TABLE,
          containerElement: table,
          itemElements: rows,
          containerSelector: table.cssSelector || `table`,
          itemSelector: 'tr',
          name: this.generateStructureName(table, 'table'),
          description: `Table with ${rows.length} rows`,
        });
      }
    }

    return structures;
  }

  /**
   * Detect lists (ul, ol) with repetitive items
   */
  private detectLists(elements: DOMElement[]): DetectedStructure[] {
    const structures: DetectedStructure[] = [];
    
    const listElements = elements.filter(el => 
      el.tagName === 'ul' || el.tagName === 'ol' || 
      el.role === 'list' || el.role === 'listbox'
    );

    for (const list of listElements) {
      // Find list items
      const items = elements.filter(el => 
        (el.tagName === 'li' || el.role === 'listitem' || el.role === 'option') &&
        this.isChildOf(el, list)
      );

      if (items.length >= this.minRepetitions) {
        structures.push({
          pattern: StructurePattern.LIST,
          containerElement: list,
          itemElements: items,
          containerSelector: list.cssSelector || this.buildSelector(list),
          itemSelector: list.role === 'listbox' ? '[role="option"]' : 'li',
          name: this.generateStructureName(list, 'list'),
          description: `List with ${items.length} items`,
        });
      }
    }

    return structures;
  }

  /**
   * Detect accordion patterns (expandable/collapsible sections)
   */
  private detectAccordions(elements: DOMElement[]): DetectedStructure[] {
    const structures: DetectedStructure[] = [];
    
    // Look for accordion containers
    const accordionContainers = elements.filter(el => {
      const className = this.getClassNameAsString(el).toLowerCase();
      return className.includes('accordion') || className.includes('collapse');
    });

    for (const container of accordionContainers) {
      // Find accordion items/panels
      const items = elements.filter(el => {
        const className = this.getClassNameAsString(el).toLowerCase();
        return (el.role === 'region' || 
         className.includes('accordion-item') ||
         className.includes('panel')) &&
        this.isChildOf(el, container);
      });

      if (items.length >= this.minRepetitions) {
        structures.push({
          pattern: StructurePattern.ACCORDION,
          containerElement: container,
          itemElements: items,
          containerSelector: container.cssSelector || this.buildSelector(container),
          itemSelector: '[role="region"]',
          name: this.generateStructureName(container, 'accordion'),
          description: `Accordion with ${items.length} panels`,
        });
      }
    }

    return structures;
  }

  /**
   * Detect tab patterns
   */
  private detectTabs(elements: DOMElement[]): DetectedStructure[] {
    const structures: DetectedStructure[] = [];
    
    const tabLists = elements.filter(el => {
      const className = this.getClassNameAsString(el).toLowerCase();
      return el.role === 'tablist' || className.includes('tab');
    });

    for (const tabList of tabLists) {
      const tabs = elements.filter(el => 
        el.role === 'tab' && this.isChildOf(el, tabList)
      );

      if (tabs.length >= this.minRepetitions) {
        structures.push({
          pattern: StructurePattern.TABS,
          containerElement: tabList,
          itemElements: tabs,
          containerSelector: tabList.cssSelector || '[role="tablist"]',
          itemSelector: '[role="tab"]',
          name: this.generateStructureName(tabList, 'tabs'),
          description: `Tab group with ${tabs.length} tabs`,
        });
      }
    }

    return structures;
  }

  /**
   * Detect grid patterns (CSS Grid or similar)
   */
  private detectGrids(elements: DOMElement[]): DetectedStructure[] {
    const structures: DetectedStructure[] = [];
    
    const grids = elements.filter(el => {
      const className = this.getClassNameAsString(el).toLowerCase();
      return el.role === 'grid' ||
      className.includes('grid') ||
      className.includes('card-container');
    });

    for (const grid of grids) {
      // Find grid cells or cards
      const cells = elements.filter(el => {
        const className = this.getClassNameAsString(el).toLowerCase();
        return (el.role === 'gridcell' || 
         el.role === 'article' ||
         className.includes('card') ||
         className.includes('item')) &&
        this.isChildOf(el, grid);
      });

      if (cells.length >= this.minRepetitions) {
        structures.push({
          pattern: StructurePattern.GRID,
          containerElement: grid,
          itemElements: cells,
          containerSelector: grid.cssSelector || this.buildSelector(grid),
          itemSelector: cells[0] ? this.buildItemSelector(cells[0]) : '.item',
          name: this.generateStructureName(grid, 'grid'),
          description: `Grid with ${cells.length} items`,
        });
      }
    }

    return structures;
  }

  /**
   * Detect carousel patterns
   */
  private detectCarousels(elements: DOMElement[]): DetectedStructure[] {
    const structures: DetectedStructure[] = [];
    
    const carousels = elements.filter(el => {
      const className = this.getClassNameAsString(el).toLowerCase();
      return el.role === 'region' &&
      (el.ariaLabel?.toLowerCase().includes('carousel') ||
       className.includes('carousel') ||
       className.includes('slider'));
    });

    for (const carousel of carousels) {
      const slides = elements.filter(el => {
        const className = this.getClassNameAsString(el).toLowerCase();
        return (el.role === 'group' || 
         className.includes('slide') ||
         className.includes('item')) &&
        this.isChildOf(el, carousel);
      });

      if (slides.length >= this.minRepetitions) {
        structures.push({
          pattern: StructurePattern.CAROUSEL,
          containerElement: carousel,
          itemElements: slides,
          containerSelector: carousel.cssSelector || this.buildSelector(carousel),
          itemSelector: slides[0] ? this.buildItemSelector(slides[0]) : '.slide',
          name: this.generateStructureName(carousel, 'carousel'),
          description: `Carousel with ${slides.length} slides`,
        });
      }
    }

    return structures;
  }

  /**
   * Detect navigation menus
   */
  private detectMenus(elements: DOMElement[]): DetectedStructure[] {
    const structures: DetectedStructure[] = [];
    
    const menus = elements.filter(el => 
      el.role === 'menu' || 
      el.role === 'menubar' ||
      el.role === 'navigation'
    );

    for (const menu of menus) {
      const items = elements.filter(el => 
        (el.role === 'menuitem' || 
         el.role === 'link' && this.isChildOf(el, menu)) &&
        this.isChildOf(el, menu)
      );

      if (items.length >= this.minRepetitions) {
        structures.push({
          pattern: StructurePattern.MENU,
          containerElement: menu,
          itemElements: items,
          containerSelector: menu.cssSelector || `[role="${menu.role}"]`,
          itemSelector: menu.role === 'menu' ? '[role="menuitem"]' : 'a',
          name: this.generateStructureName(menu, 'menu'),
          description: `Menu with ${items.length} items`,
        });
      }
    }

    return structures;
  }

  /**
   * Check if element is a child of container
   */
  private isChildOf(element: DOMElement, container: DOMElement): boolean {
    if (!element.cssSelector || !container.cssSelector) return false;
    return element.cssSelector.includes(container.cssSelector);
  }

  /**
   * Generate a meaningful name for the structure
   */
  private generateStructureName(element: DOMElement, type: string): string {
    // Try to get name from aria-label
    if (element.ariaLabel && element.ariaLabel.length < 50) {
      return this.toCamelCase(element.ariaLabel);
    }
    
    // Try to get name from ID
    if (element.id) {
      return this.toCamelCase(element.id);
    }
    
    // Try to extract meaningful name from class names
    const className = this.getClassNameAsString(element);
    if (className) {
      const meaningfulClass = this.extractMeaningfulClassName(className, type);
      if (meaningfulClass) {
        return this.toCamelCase(meaningfulClass);
      }
    }
    
    // Try to get name from short text content
    if (element.textContent && element.textContent.length > 0 && element.textContent.length < 30) {
      return this.toCamelCase(element.textContent);
    }
    
    // Try to extract from CSS selector path
    if (element.cssSelector) {
      const nameFromSelector = this.extractNameFromSelector(element.cssSelector, type);
      if (nameFromSelector) {
        return nameFromSelector;
      }
    }
    
    // Fallback to type-based name
    return `${type}Container`;
  }

  /**
   * Extract meaningful class name that might describe the element
   */
  private extractMeaningfulClassName(className: string, type: string): string | null {
    const classes = className.split(/\s+/);
    
    // Look for classes that contain meaningful words (not just layout/utility classes)
    const meaningfulClasses = classes.filter(cls => {
      const lower = cls.toLowerCase();
      // Skip common utility/layout classes
      if (lower.match(/^(container|wrapper|flex|grid|row|col|px-|py-|m-|p-|w-|h-|text-|bg-|border|rounded)/)) {
        return false;
      }
      // Skip the type itself in the class name to avoid redundancy
      if (lower === type || lower === `${type}-container`) {
        return false;
      }
      // Include classes with meaningful names
      return cls.length > 2;
    });
    
    return meaningfulClasses[0] || null;
  }

  /**
   * Extract name from CSS selector path
   */
  private extractNameFromSelector(selector: string, type: string): string | null {
    // Try to find ID in selector
    const idMatch = selector.match(/#([a-zA-Z][\w-]*)/);
    if (idMatch && idMatch[1]) {
      return this.toCamelCase(idMatch[1]);
    }
    
    // Try to find meaningful class in selector
    const classMatch = selector.match(/\.([a-zA-Z][\w-]*)/g);
    if (classMatch && classMatch.length > 0) {
      // Get the last class as it's often most specific
      const lastClassWithDot = classMatch[classMatch.length - 1];
      if (lastClassWithDot) {
        const lastClass = lastClassWithDot.substring(1);
        const lower = lastClass.toLowerCase();
        
        // Skip if it's just the type name
        if (lower !== type && lower !== `${type}-container` && !lower.match(/^(container|wrapper|body|section)$/)) {
          return this.toCamelCase(lastClass);
        }
      }
    }
    
    return null;
  }

  /**
   * Build a selector for an element
   */
  private buildSelector(element: DOMElement): string {
    if (element.id) return `#${element.id}`;
    if (element.cssSelector) return element.cssSelector;
    
    const tag = element.tagName;
    const classes = element.className ? `.${element.className.split(' ').join('.')}` : '';
    return `${tag}${classes}`;
  }

  /**
   * Build item selector based on first item
   */
  private buildItemSelector(item: DOMElement): string {
    if (item.role) return `[role="${item.role}"]`;
    
    const tag = item.tagName;
    if (item.className) {
      const firstClass = item.className.split(' ')[0];
      return `.${firstClass}`;
    }
    
    return tag;
  }

  /**
   * Convert string to camelCase
   */
  private toCamelCase(str: string): string {
    return str
      .replace(/[^a-zA-Z0-9]+(.)/g, (_, chr) => chr.toUpperCase())
      .replace(/^[A-Z]/, (chr) => chr.toLowerCase());
  }

  /**
   * Remove elements that are part of detected structures
   */
  public filterStructuralElements(
    elements: DOMElement[],
    structures: DetectedStructure[]
  ): DOMElement[] {
    const structuralElementSelectors = new Set<string>();
    
    // Collect all selectors of structural elements
    for (const structure of structures) {
      structure.itemElements.forEach(item => {
        if (item.cssSelector) {
          structuralElementSelectors.add(item.cssSelector);
        }
      });
    }

    // Filter out elements that are part of structures
    return elements.filter(el => 
      !el.cssSelector || !structuralElementSelectors.has(el.cssSelector)
    );
  }
}
