/**
 * Structure patterns for grouped elements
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
 * ARIA roles supported by Playwright's getByRole locator
 */
export type AriaRole =
  | 'alert'
  | 'alertdialog'
  | 'application'
  | 'article'
  | 'banner'
  | 'blockquote'
  | 'button'
  | 'caption'
  | 'cell'
  | 'checkbox'
  | 'code'
  | 'columnheader'
  | 'combobox'
  | 'complementary'
  | 'contentinfo'
  | 'definition'
  | 'deletion'
  | 'dialog'
  | 'directory'
  | 'document'
  | 'emphasis'
  | 'feed'
  | 'figure'
  | 'form'
  | 'generic'
  | 'grid'
  | 'gridcell'
  | 'group'
  | 'heading'
  | 'img'
  | 'insertion'
  | 'link'
  | 'list'
  | 'listbox'
  | 'listitem'
  | 'log'
  | 'main'
  | 'marquee'
  | 'math'
  | 'meter'
  | 'menu'
  | 'menubar'
  | 'menuitem'
  | 'menuitemcheckbox'
  | 'menuitemradio'
  | 'navigation'
  | 'none'
  | 'note'
  | 'option'
  | 'paragraph'
  | 'presentation'
  | 'progressbar'
  | 'radio'
  | 'radiogroup'
  | 'region'
  | 'row'
  | 'rowgroup'
  | 'rowheader'
  | 'scrollbar'
  | 'search'
  | 'searchbox'
  | 'separator'
  | 'slider'
  | 'spinbutton'
  | 'status'
  | 'strong'
  | 'subscript'
  | 'superscript'
  | 'switch'
  | 'tab'
  | 'table'
  | 'tablist'
  | 'tabpanel'
  | 'term'
  | 'textbox'
  | 'time'
  | 'timer'
  | 'toolbar'
  | 'tooltip'
  | 'tree'
  | 'treegrid'
  | 'treeitem';

/**
 * Locator strategy priority based on Playwright best practices
 * Higher priority = more reliable and maintainable
 */
export enum LocatorStrategy {
  ROLE = 'role', // Highest priority - accessible and semantic
  LABEL = 'label', // Form elements with labels
  PLACEHOLDER = 'placeholder', // Input elements
  TEXT = 'text', // Visible text content
  ALT_TEXT = 'altText', // Images and media
  TITLE = 'title', // Elements with title attribute
  TEST_ID = 'testId', // data-testid attribute
  CSS = 'css', // CSS selector (lowest priority)
}

/**
 * Configuration for locator generation
 */
export interface LocatorConfig {
  strategy: LocatorStrategy;
  value: string;
  role?: AriaRole;
  exact?: boolean;
  name?: string; // For role-based locators
  hasText?: string; // Additional filtering
  isUnique: boolean;
  confidence: number; // 0-100, how confident we are this locator is stable
}

/**
 * Represents a parsed DOM element with all relevant attributes
 */
export interface DOMElement {
  tagName: string;
  id?: string;
  className?: string;
  textContent?: string;
  attributes: Record<string, string>;
  role?: AriaRole;
  ariaLabel?: string;
  placeholder?: string;
  alt?: string;
  title?: string;
  testId?: string;
  xpath?: string;
  cssSelector?: string;
  isInteractive: boolean; // button, input, link, etc.
  children?: DOMElement[];
  customName?: string; // User-defined identifier name
}

/**
 * Represents a Page Object element with its locator and metadata
 */
export interface PageObjectElement {
  name: string; // Camel-case property name for the page object
  description?: string;
  locator: LocatorConfig;
  elementType: string; // button, input, link, etc.
  isRequired: boolean; // Whether this is a critical element
  actions?: string[]; // Suggested actions: click, fill, check, etc.
  attributes?: Record<string, string>; // All HTML attributes from the element
}

/**
 * Complete Page Object Model representation
 */
export interface PageObjectModel {
  pageName: string;
  url?: string;
  description?: string; // LLM-generated page description
  elements: PageObjectElement[];
  timestamp: Date;
  metadata?: {
    totalElements: number;
    interactiveElements: number;
    uniqueLocators: number;
  };
}

/**
 * Validation result for locator uniqueness
 */
export interface LocatorValidationResult {
  isUnique: boolean;
  count: number;
  conflicts?: string[]; // Other elements matching the same locator
}

/**
 * Scraper configuration options
 */
export interface ScraperConfig {
  url: string;
  outputPath?: string;
  className?: string; // Page object class name
  includeNonInteractive?: boolean; // Include non-interactive elements
  maxDepth?: number; // Max DOM depth to traverse
  excludeSelectors?: string[]; // Elements to exclude (e.g., ads, analytics)
  preferredStrategy?: LocatorStrategy; // Override default strategy priority
  generateTypeScript?: boolean; // Generate TypeScript page objects
  headless?: boolean; // Run browser in headless mode
  waitForContentMs?: number; // Additional wait time for dynamic content (default: 2000ms)
}

/**
 * Element interaction capabilities
 */
export interface ElementCapabilities {
  canClick: boolean;
  canType: boolean;
  canCheck: boolean;
  canSelect: boolean;
  canHover: boolean;
  canDrag: boolean;
}
