import type { Page } from 'playwright';
import type { DOMElement } from '../utils/types.js';
import { logger } from '../utils/logger.js';
import { DOMParserService } from './domParserService.js';

/**
 * InteractiveScraperService
 * Provides a visual UI overlay for interactive element selection
 * Similar to Playwright codegen but customized for scraping
 */
export class InteractiveScraperService {
  private page: Page;
  private selectedElements: DOMElement[] = [];
  private isActive = false;

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * Start interactive mode with visual overlay
   */
  public async startInteractiveMode(): Promise<{ elements: DOMElement[]; customTestIdAttribute?: string }> {
    logger.info('Starting interactive element selection mode');
    
    // Wait a moment for page to stabilize after any redirects
    await new Promise(resolve => setTimeout(resolve, 500));
    
    // Inject the overlay UI with retry logic for navigation
    let injected = false;
    const maxRetries = 5; // Increased for SSO scenarios
    for (let i = 0; i < maxRetries && !injected; i++) {
      try {
        await this.injectOverlayUI();
        injected = true;
        logger.info('Overlay UI injected successfully');
      } catch (error: any) {
        if (error.message?.includes('Execution context was destroyed') || 
            error.message?.includes('Target closed')) {
          logger.warn(`Navigation detected during overlay injection (attempt ${i + 1}/${maxRetries}). Retrying...`);
          // Progressive backoff: wait longer on each retry
          const waitTime = 1500 * (i + 1);
          await new Promise(resolve => setTimeout(resolve, waitTime));
        } else {
          throw error;
        }
      }
    }
    
    if (!injected) {
      throw new Error('Failed to inject overlay UI after multiple attempts due to repeated navigation. The page may still be redirecting.');
    }

    // Capture a screenshot right after overlay injection to verify visibility
    try {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const screenshotPath = `overlay-debug-${timestamp}.png`;
      await this.page.screenshot({ path: screenshotPath, fullPage: true });
      logger.info(`Screenshot captured after overlay injection: ${screenshotPath}`);
    } catch (screenshotErr) {
      logger.warn('Failed to capture screenshot for debugging', { error: String(screenshotErr) });
    }
    
    // Wait for user to finish selecting elements
    this.isActive = true;
    const result = await this.waitForSelection();
    
    logger.info(`Interactive mode completed with ${result.elements.length} elements selected`);
    if (result.customTestIdAttribute) {
      logger.info(`Custom testId attribute: ${result.customTestIdAttribute}`);
    }
    return result;
  }

  /**
   * Inject custom UI overlay into the page
   */
  private async injectOverlayUI(): Promise<void> {
    try {
      await this.page.evaluate(() => {
        // Check if already injected
        if (document.getElementById('scraper-overlay')) {
          return;
        }

        // Create overlay container
        const overlay = document.createElement('div');
        overlay.id = 'scraper-overlay';
        overlay.innerHTML = `
        <div id="scraper-toolbar">
          <div id="scraper-toolbar-left">
            <span id="scraper-title">🎯 Interactive Scraper</span>
            <button id="scraper-toggle-panel" title="Toggle element list">📋 Elements (<span id="scraper-count">0</span>)</button>
            <div id="scraper-testid-selector" style="margin-left: 15px; display: none;">
              <label style="color: white; font-size: 12px; margin-right: 5px;">🎯 TestID Attr:</label>
              <select id="scraper-testid-dropdown" title="Select custom testId attribute">
                <option value="">None (default)</option>
              </select>
            </div>
          </div>
          <div id="scraper-toolbar-controls">
            <button id="scraper-pause" title="Pause to interact with page">⏸️ Pause</button>
            <button id="scraper-clear" title="Clear all selections">🗑️ Clear</button>
            <button id="scraper-done" title="Finish and generate page object">✅ Done</button>
            <button id="scraper-cancel" title="Cancel without saving">❌ Cancel</button>
          </div>
        </div>
        <div id="scraper-panel" style="display: none;">
          <div id="scraper-panel-header">
            <span>Selected Elements</span>
            <button id="scraper-close-panel" title="Close panel">✕</button>
          </div>
          <div id="scraper-elements">
            <div id="scraper-elements-list"></div>
          </div>
        </div>
        <div id="scraper-resume-btn" style="display: block; position: fixed; bottom: 30px; left: 50%; transform: translateX(-50%); pointer-events: all; z-index: 1000000;">
          <button id="scraper-resume" title="Resume element selection" style="padding: 16px 32px; border: none; border-radius: 50px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; font-size: 16px; font-weight: 600; cursor: pointer; box-shadow: 0 8px 24px rgba(102, 126, 234, 0.4); transition: all 0.3s;">▶️ Resume Selection</button>
        </div>
        <div id="scraper-highlight"></div>
      `;

      // Add styles
      const style = document.createElement('style');
      style.textContent = `
        #scraper-overlay {
          position: fixed;
          top: 0;
          left: 0;
          width: 100%;
          height: 100%;
          z-index: 999999;
          pointer-events: none;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }

        #scraper-testid-dropdown {
          background: rgba(0, 0, 0, 0.8);
          color: white;
          border: 1px solid rgba(255, 255, 255, 0.3);
          border-radius: 4px;
          padding: 4px 8px;
          font-size: 12px;
          cursor: pointer;
          outline: none;
        }

        #scraper-testid-dropdown:hover {
          background: rgba(0, 0, 0, 0.9);
          border-color: rgba(255, 255, 255, 0.5);
        }

        #scraper-testid-dropdown option {
          background: #1a1a1a;
          color: white;
        }

        #scraper-testid-selector {
          display: flex;
          align-items: center;
        }

        #scraper-toolbar {
          position: fixed;
          top: 10px;
          left: 50%;
          transform: translateX(-50%);
          width: auto;
          max-width: calc(100% - 40px);
          height: auto;
          background: linear-gradient(135deg, rgba(102, 126, 234, 0.95) 0%, rgba(118, 75, 162, 0.95) 100%);
          backdrop-filter: blur(10px);
          box-shadow: 0 4px 20px rgba(0,0,0,0.25);
          border-radius: 12px;
          pointer-events: all;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 12px 20px;
          z-index: 1000000;
        }

        #scraper-toolbar-left {
          display: flex;
          align-items: center;
          gap: 16px;
        }

        #scraper-title {
          color: white;
          font-size: 16px;
          font-weight: 600;
          margin-right: 8px;
        }

        #scraper-toolbar-controls {
          display: flex;
          gap: 8px;
        }

        #scraper-toolbar button {
          padding: 8px 16px;
          border: none;
          border-radius: 6px;
          background: rgba(255,255,255,0.95);
          color: #333;
          cursor: pointer;
          font-size: 13px;
          font-weight: 500;
          transition: all 0.2s;
          white-space: nowrap;
        }

        #scraper-toolbar button:hover {
          background: white;
          transform: translateY(-1px);
          box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        }

        #scraper-toggle-panel {
          background: rgba(255,255,255,0.2) !important;
          color: white !important;
          border: 1px solid rgba(255,255,255,0.3) !important;
        }

        #scraper-toggle-panel:hover {
          background: rgba(255,255,255,0.3) !important;
        }

        #scraper-pause {
          background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%) !important;
          color: white !important;
        }

        #scraper-done {
          background: linear-gradient(135deg, #11998e 0%, #38ef7d 100%) !important;
          color: white !important;
        }

        #scraper-cancel {
          background: linear-gradient(135deg, #eb3349 0%, #f45c43 100%) !important;
          color: white !important;
        }

        #scraper-panel {
          position: fixed;
          top: 80px;
          right: 10px;
          width: 400px;
          max-height: calc(100vh - 100px);
          background: rgba(255, 255, 255, 0.98);
          backdrop-filter: blur(10px);
          box-shadow: 0 4px 20px rgba(0,0,0,0.2);
          border-radius: 12px;
          pointer-events: all;
          display: flex;
          flex-direction: column;
          z-index: 999999;
        }

        #scraper-panel-header {
          padding: 16px 20px;
          background: #f8f9fa;
          border-bottom: 1px solid #e0e0e0;
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-weight: 600;
          color: #333;
        }

        #scraper-close-panel {
          padding: 4px 8px;
          background: transparent;
          border: none;
          color: #666;
          cursor: pointer;
          font-size: 18px;
          border-radius: 4px;
          transition: all 0.2s;
        }

        #scraper-close-panel:hover {
          background: #e0e0e0;
          color: #333;
        }

        #scraper-resume-btn {
          position: fixed;
          bottom: 30px;
          left: 50%;
          transform: translateX(-50%);
          pointer-events: all;
          z-index: 1000000;
        }

        #scraper-resume {
          padding: 16px 32px;
          border: none;
          border-radius: 50px;
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
          font-size: 16px;
          font-weight: 600;
          cursor: pointer;
          box-shadow: 0 8px 24px rgba(102, 126, 234, 0.4);
          transition: all 0.3s;
        }

        #scraper-resume:hover {
          transform: translateY(-2px);
          box-shadow: 0 12px 32px rgba(102, 126, 234, 0.6);
        }

        #scraper-elements {
          flex: 1;
          overflow-y: auto;
          background: white;
        }

        #scraper-elements-list {
          padding: 12px;
        }

        .scraper-element-item {
          padding: 12px;
          margin-bottom: 8px;
          background: #f8f9fa;
          border-radius: 8px;
          border-left: 3px solid #667eea;
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          transition: all 0.2s;
        }

        .scraper-element-item:hover {
          background: #e9ecef;
          transform: translateX(-2px);
          box-shadow: 0 2px 8px rgba(0,0,0,0.1);
        }

        .scraper-element-info {
          flex: 1;
          min-width: 0;
        }

        .scraper-element-tag {
          font-weight: 600;
          color: #667eea;
          font-size: 12px;
          text-transform: uppercase;
          margin-bottom: 4px;
        }

        .scraper-element-text {
          font-size: 13px;
          color: #333;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          margin-bottom: 4px;
        }

        .scraper-element-selector {
          font-size: 11px;
          color: #888;
          font-family: 'Monaco', 'Courier New', monospace;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .scraper-element-name {
          margin-top: 6px;
          display: flex;
          align-items: center;
          gap: 6px;
        }

        .scraper-element-name-label {
          font-size: 10px;
          color: #667eea;
          font-weight: 600;
          text-transform: uppercase;
        }

        .scraper-element-name-input {
          flex: 1;
          padding: 4px 8px;
          border: 1px solid #e0e0e0;
          border-radius: 4px;
          font-size: 12px;
          font-family: 'Monaco', 'Courier New', monospace;
          transition: all 0.2s;
        }

        .scraper-element-name-input:focus {
          outline: none;
          border-color: #667eea;
          box-shadow: 0 0 0 2px rgba(102, 126, 234, 0.1);
        }

        .scraper-element-name-input::placeholder {
          color: #ccc;
          font-style: italic;
        }

        .scraper-element-remove {
          padding: 4px 8px;
          background: #dc3545;
          color: white;
          border: none;
          border-radius: 4px;
          cursor: pointer;
          font-size: 11px;
          margin-left: 8px;
          flex-shrink: 0;
        }

        .scraper-element-remove:hover {
          background: #c82333;
        }

        #scraper-highlight {
          position: absolute;
          pointer-events: none;
          border: 2px solid #667eea;
          background: rgba(102, 126, 234, 0.1);
          box-shadow: 0 0 0 2px rgba(102, 126, 234, 0.2);
          transition: all 0.1s ease;
          display: none;
          z-index: 999998;
        }

        .scraper-selected {
          outline: 2px solid #38ef7d !important;
          outline-offset: 2px;
          background: rgba(56, 239, 125, 0.1) !important;
        }

        .scraper-hover {
          outline: 2px dashed #667eea !important;
          outline-offset: 2px;
        }

        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.6; }
        }

        .scraper-selecting {
          animation: pulse 1s infinite;
        }
      `;

      // Mark the style so it can be re-attached if a SPA rewrite removes it
      style.setAttribute('data-scraper-style', '1');
      document.head.appendChild(style);
      document.body.appendChild(overlay);

      // Debug: log that overlay was injected
      console.log('[Scraper] Overlay HTML injected to DOM. Overlay ID:', document.getElementById('scraper-overlay')?.id);
      console.log('[Scraper] Resume button:', document.getElementById('scraper-resume-btn'));
      console.log('[Scraper] Toolbar:', document.getElementById('scraper-toolbar'));

      // (visibility and resume button inline styles are applied after state initialization)

      // Keep overlay persistent across SPA DOM rewrites: if the page replaces body/html
      // (common in modern apps), re-append the same overlay node and style when removed.
      try {
        const observer = new MutationObserver(() => {
          if (!document.getElementById('scraper-overlay')) {
            try {
              // Re-append style if missing
              if (!document.querySelector('style[data-scraper-style]')) {
                document.head.appendChild(style);
              }
              document.body.appendChild(overlay);
            } catch (e) {
              // ignore
            }
          }
        });

        observer.observe(document.documentElement, { childList: true, subtree: true });
        // Store observer for potential cleanup (not strictly necessary here)
        (window as any).__scraperOverlayObserver = observer;
      } catch (e) {
        // Some pages may disallow MutationObserver; ignore failure and proceed
      }

      // Initialize state - start paused
      (window as any).__scraperState = {
        selectedElements: new Map(),
        isDone: false,
        isCancelled: false,
        isPaused: true, // Start paused by default
        customTestIdAttribute: '', // Store selected custom testId attribute
      };

      // Hide toolbar and show resume button on startup (ensure pointer events are enabled)
      const toolbar = document.getElementById('scraper-toolbar');
      const resumeBtn = document.getElementById('scraper-resume-btn');
      if (toolbar) toolbar.style.display = 'none';
      if (resumeBtn) {
        resumeBtn.style.display = 'block';
        resumeBtn.style.pointerEvents = 'all';
      }

      // Debug: confirm visibility settings applied
      console.log('[Scraper] Resume button visibility:', resumeBtn?.style.display, 'pointerEvents:', resumeBtn?.style.pointerEvents);
      console.log('[Scraper] Toolbar visibility:', toolbar?.style.display);
      console.log('[Scraper] Scraper state initialized, isPaused=true');

      // Extra debugging: check computed styles after a small delay to catch if anything overrides
      setTimeout(() => {
        if (resumeBtn) {
          const computed = window.getComputedStyle(resumeBtn);
          console.log('[Scraper] Resume button computed styles - display:', computed.display, 'visibility:', computed.visibility, 'opacity:', computed.opacity, 'zIndex:', computed.zIndex);
        }
        if (overlay) {
          const computed = window.getComputedStyle(overlay);
          console.log('[Scraper] Overlay computed styles - display:', computed.display, 'visibility:', computed.visibility, 'opacity:', computed.opacity, 'zIndex:', computed.zIndex);
        }
      }, 100);

      // Add event listeners
      const state = (window as any).__scraperState;

      // Mouse move handler
      const mouseMoveHandler = (e: MouseEvent) => {
        if (state.isPaused) return;
        const target = e.target as HTMLElement;
        
        // Ignore overlay elements
        if (target.closest('#scraper-overlay')) {
          return;
        }

        // Highlight element under cursor
        const highlight = document.getElementById('scraper-highlight');
        if (highlight) {
          const rect = target.getBoundingClientRect();
          highlight.style.display = 'block';
          highlight.style.left = rect.left + window.scrollX + 'px';
          highlight.style.top = rect.top + window.scrollY + 'px';
          highlight.style.width = rect.width + 'px';
          highlight.style.height = rect.height + 'px';
        }

        // Add hover class
        const hovered = document.querySelector('.scraper-hover');
        if (hovered) {
          hovered.classList.remove('scraper-hover');
        }
        target.classList.add('scraper-hover');
      };

      // Track mouse movement for hover effect
      document.addEventListener('mousemove', mouseMoveHandler);

      // Click handler
      const clickHandler = (e: MouseEvent) => {
        if (state.isPaused) return;
        
        const target = e.target as HTMLElement;
        
        // Ignore clicks on overlay
        if (target.closest('#scraper-overlay')) {
          return;
        }

        e.preventDefault();
        e.stopPropagation();

        // Generate a unique key for this element
        const elementKey = target.tagName + ':' + (target.id || '') + ':' + target.className;
        
        // Toggle selection
        if (state.selectedElements.has(elementKey)) {
          state.selectedElements.delete(elementKey);
          target.classList.remove('scraper-selected');
        } else {
          // Extract element data
          const elementData = {
            tagName: target.tagName.toLowerCase(),
            textContent: target.textContent?.trim().substring(0, 100) || '',
            id: target.id,
            className: target.className,
            role: target.getAttribute('role'),
            ariaLabel: target.getAttribute('aria-label'),
            element: target,
            customName: '', // Initialize with empty custom name
          };
          
          state.selectedElements.set(elementKey, elementData);
          target.classList.add('scraper-selected');
        }

        // Update the list
        updateElementsList();
      };

      // Handle element selection
      document.addEventListener('click', clickHandler, true);

      // Update elements list display
      function updateElementsList() {
        const list = document.getElementById('scraper-elements-list');
        if (!list) return;

        list.innerHTML = '';
        
        if (state.selectedElements.size === 0) {
          list.innerHTML = '<div style="padding: 20px; text-align: center; color: #999;">No elements selected yet</div>';
          return;
        }

        state.selectedElements.forEach((data: any, key: string) => {
          const item = document.createElement('div');
          item.className = 'scraper-element-item';
          
          const info = document.createElement('div');
          info.className = 'scraper-element-info';
          
          const tag = document.createElement('div');
          tag.className = 'scraper-element-tag';
          tag.textContent = data.tagName;
          
          const text = document.createElement('div');
          text.className = 'scraper-element-text';
          text.textContent = data.textContent || data.ariaLabel || '(no text)';
          
          const selector = document.createElement('div');
          selector.className = 'scraper-element-selector';
          selector.textContent = data.id ? `#${data.id}` : `.${data.className.split(' ')[0] || 'element'}`;
          
          // Custom name input
          const nameContainer = document.createElement('div');
          nameContainer.className = 'scraper-element-name';
          
          const nameLabel = document.createElement('span');
          nameLabel.className = 'scraper-element-name-label';
          nameLabel.textContent = 'Name:';
          
          const nameInput = document.createElement('input');
          nameInput.type = 'text';
          nameInput.className = 'scraper-element-name-input';
          nameInput.placeholder = 'e.g., loginButton, searchInput...';
          nameInput.value = data.customName || '';
          nameInput.onclick = (e) => e.stopPropagation(); // Prevent event bubbling
          nameInput.oninput = (e) => {
            const target = e.target as HTMLInputElement;
            data.customName = target.value;
          };
          
          nameContainer.appendChild(nameLabel);
          nameContainer.appendChild(nameInput);
          
          info.appendChild(tag);
          info.appendChild(text);
          info.appendChild(selector);
          info.appendChild(nameContainer);
          
          const removeBtn = document.createElement('button');
          removeBtn.className = 'scraper-element-remove';
          removeBtn.textContent = '✕';
          removeBtn.onclick = () => {
            state.selectedElements.delete(key);
            data.element.classList.remove('scraper-selected');
            updateElementsList();
          };
          
          item.appendChild(info);
          item.appendChild(removeBtn);
          list.appendChild(item);

          // Highlight on hover
          item.addEventListener('mouseenter', () => {
            data.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
            data.element.classList.add('scraper-selecting');
          });
          
          item.addEventListener('mouseleave', () => {
            data.element.classList.remove('scraper-selecting');
          });
        });

        // Update element count in toolbar
        const countEl = document.getElementById('scraper-count');
        if (countEl) {
          countEl.textContent = state.selectedElements.size.toString();
        }
      }

      // Pause/Resume functionality
      const pauseScraping = () => {
        state.isPaused = true;
        const toolbar = document.getElementById('scraper-toolbar');
        const panel = document.getElementById('scraper-panel');
        const highlight = document.getElementById('scraper-highlight');
        const resumeBtn = document.getElementById('scraper-resume-btn');
        
        if (toolbar) toolbar.style.display = 'none';
        if (panel) panel.style.display = 'none';
        if (highlight) highlight.style.display = 'none';
        if (resumeBtn) resumeBtn.style.display = 'block';
        
        // Remove hover highlights
        document.querySelectorAll('.scraper-hover').forEach(el => {
          el.classList.remove('scraper-hover');
        });
      };

      const resumeScraping = () => {
        state.isPaused = false;
        const toolbar = document.getElementById('scraper-toolbar');
        const resumeBtn = document.getElementById('scraper-resume-btn');
        
        console.log('[Scraper] Resume button clicked, showing toolbar');
        if (toolbar) {
          toolbar.style.display = 'flex';
          console.log('[Scraper] Toolbar display set to flex');
        }
        if (resumeBtn) {
          resumeBtn.style.display = 'none';
          console.log('[Scraper] Resume button hidden');
        }
        
        // Analyze and display top 3 most frequent attributes
        analyzeAndDisplayTopAttributes();
      };

      const analyzeAndDisplayTopAttributes = () => {
        // Get all elements on the page
        const allElements = document.querySelectorAll('*');
        const attributeCount: Record<string, number> = {};
        
        // Count attribute frequency across all elements
        allElements.forEach(element => {
          Array.from(element.attributes).forEach(attr => {
            const attrName = attr.name;
            attributeCount[attrName] = (attributeCount[attrName] || 0) + 1;
          });
        });
        
        // Get top 10 most frequent attributes (excluding very common ones)
        const excludeAttrs = ['style', 'class'];
        const sortedAttrs = Object.entries(attributeCount)
          .filter(([attr]) => !excludeAttrs.includes(attr))
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10);
        
        // Populate dropdown with top attributes
        const dropdown = document.getElementById('scraper-testid-dropdown') as HTMLSelectElement;
        const selectorDiv = document.getElementById('scraper-testid-selector');
        
        if (dropdown && sortedAttrs.length > 0) {
          // Clear existing options except the first one
          dropdown.innerHTML = '<option value="">None (default)</option>';
          
          // Add top attributes
          sortedAttrs.forEach(([attr, count]) => {
            const option = document.createElement('option');
            option.value = attr;
            option.textContent = `${attr} (${count})`;
            dropdown.appendChild(option);
          });
          
          // Show the selector
          if (selectorDiv) selectorDiv.style.display = 'flex';
        }
      };

      // Toggle panel visibility
      const togglePanel = () => {
        const panel = document.getElementById('scraper-panel');
        if (panel) {
          panel.style.display = panel.style.display === 'none' ? 'flex' : 'none';
        }
      };

      // Control buttons
      document.getElementById('scraper-pause')?.addEventListener('click', pauseScraping);
      
      document.getElementById('scraper-resume')?.addEventListener('click', resumeScraping);

      document.getElementById('scraper-toggle-panel')?.addEventListener('click', togglePanel);

      document.getElementById('scraper-close-panel')?.addEventListener('click', () => {
        const panel = document.getElementById('scraper-panel');
        if (panel) panel.style.display = 'none';
      });

      document.getElementById('scraper-done')?.addEventListener('click', () => {
        state.isDone = true;
      });

      document.getElementById('scraper-cancel')?.addEventListener('click', () => {
        state.isCancelled = true;
      });

      // Handle custom testId attribute selection
      document.getElementById('scraper-testid-dropdown')?.addEventListener('change', (e) => {
        const dropdown = e.target as HTMLSelectElement;
        state.customTestIdAttribute = dropdown.value;
        console.log(`Custom TestID attribute set to: ${dropdown.value || 'default'}`);
      });

      document.getElementById('scraper-clear')?.addEventListener('click', () => {
        state.selectedElements.forEach((data: any) => {
          data.element.classList.remove('scraper-selected');
        });
        state.selectedElements.clear();
        updateElementsList();
      });

      updateElementsList();
      });
    } catch (error: any) {
      // Re-throw navigation errors to be handled by the retry logic
      if (error.message?.includes('Execution context was destroyed') || 
          error.message?.includes('Target closed')) {
        throw error;
      }
      logger.error('Error injecting overlay UI:', error);
      throw error;
    }
  }

  /**
   * Wait for user to complete selection
   */
  private async waitForSelection(): Promise<{ elements: DOMElement[]; customTestIdAttribute?: string }> {
    return new Promise((resolve) => {
      const checkInterval = setInterval(async () => {
        try {
          const state = await this.page.evaluate(() => {
            return (window as any).__scraperState;
          });

          if (state.isDone || state.isCancelled) {
            clearInterval(checkInterval);
            
            if (state.isCancelled) {
              await this.cleanup();
              resolve({ elements: [] });
              return;
            }

            // Extract selected elements
            const elements = await this.extractSelectedElements();
            await this.cleanup();
            resolve({ 
              elements, 
              customTestIdAttribute: state.customTestIdAttribute || undefined 
            });
          }
        } catch (error: any) {
          // Handle navigation/context destruction gracefully
          if (error.message?.includes('Execution context was destroyed') || 
              error.message?.includes('Target closed')) {
            logger.warn('Page navigation detected during interactive mode. Re-injecting overlay...');
            
            // Re-inject the overlay UI after navigation
            try {
              await this.injectOverlayUI();
            } catch (reinjectError) {
              logger.error('Failed to re-inject overlay after navigation', reinjectError);
            }
          } else {
            logger.error('Error checking scraper state:', error);
          }
        }
      }, 500);
    });
  }

  /**
   * Extract selected elements from the page
   */
  private async extractSelectedElements(): Promise<DOMElement[]> {
    logger.info('Extracting selected elements from page');
    
    let elementData: any[];
    try {
      elementData = await this.page.evaluate(() => {
        const state = (window as any).__scraperState;
        const elements: any[] = [];
        
        state.selectedElements.forEach((data: any) => {
          const el = data.element;
          elements.push({
            tagName: data.tagName,
            textContent: data.textContent,
            id: data.id,
            className: data.className,
            role: data.role,
            ariaLabel: data.ariaLabel,
            placeholder: el.getAttribute('placeholder'),
            title: el.getAttribute('title'),
            alt: el.getAttribute('alt'),
            testId: el.getAttribute('data-testid') || el.getAttribute('data-test-id'),
            customName: data.customName || '',
          });
        });
        
        return elements;
      });
    } catch (error: any) {
      logger.warn('Failed to extract elements (likely due to navigation):', error.message);
      return [];
    }

    logger.info(`Raw element data received: ${elementData.length} elements to process`);

    // Convert to DOMElement format - create basic elements with error handling
    const selectedElements: DOMElement[] = [];
    
    elementData.forEach((data: any, index: number) => {
      try {
        // Validate data before processing
        if (!data || typeof data !== 'object') {
          logger.warn(`[Element ${index}] Skipping: invalid element data structure`);
          return;
        }

        // Helper to create valid ID selector
        const getIdSelector = (id: string): string => {
          // IDs starting with digits are invalid in CSS selectors, use attribute selector
          return /^\d/.test(id) ? `[id="${id}"]` : `#${id}`;
        };

        const element: DOMElement = {
          tagName: data.tagName || 'unknown',
          textContent: data.textContent || '',
          id: data.id || '',
          className: data.className || '',
          role: data.role as any,
          ariaLabel: data.ariaLabel || undefined,
          placeholder: data.placeholder || undefined,
          title: data.title || undefined,
          alt: data.alt || undefined,
          testId: data.testId || undefined,
          cssSelector: data.id ? getIdSelector(data.id) : (data.className ? `.${data.className.split(' ')[0]}` : data.tagName),
          attributes: {},
          isInteractive: true, // Assume user-selected elements are interactive
          customName: data.customName || undefined,
        };
        
        logger.info(`[Element ${index}] Successfully created: tagName=${element.tagName}, customName=${element.customName || '(none)'}`);

        selectedElements.push(element);
      } catch (err) {
        logger.warn(`Failed to process element ${index} (tagName: ${data?.tagName}), skipping`, { error: String(err) });
        // Continue with next element instead of crashing
      }
    });

    logger.info(`Extracted ${selectedElements.length} selected elements (${elementData.length - selectedElements.length} skipped due to errors)`);
    return selectedElements;
  }

  /**
   * Clean up overlay UI
   */
  private async cleanup(): Promise<void> {
    try {
      await this.page.evaluate(() => {
        // Remove overlay
        const overlay = document.getElementById('scraper-overlay');
        if (overlay) {
          overlay.remove();
        }

        // Remove selected classes
        document.querySelectorAll('.scraper-selected, .scraper-hover, .scraper-selecting').forEach(el => {
          el.classList.remove('scraper-selected', 'scraper-hover', 'scraper-selecting');
        });

        // Clean up state
        delete (window as any).__scraperState;
          // Disconnect MutationObserver if present
          try {
            const obs = (window as any).__scraperOverlayObserver;
            if (obs && typeof obs.disconnect === 'function') obs.disconnect();
            delete (window as any).__scraperOverlayObserver;
          } catch (e) {
            // ignore
          }
      });
    } catch (error: any) {
      logger.warn('Failed to cleanup overlay (page may have navigated):', error.message);
    }

    this.isActive = false;
  }
}
