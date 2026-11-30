const React = require('react');
const { useState, useRef, useEffect, useCallback } = React;
const Icons = require('./shared/Icons');
const AccountSwitcher = require('./shared/AccountSwitcher');
const { cn } = require('../lib/utils');

const {MIN_WIDTH,COLLAPSE_THRESHOLD,MAX_WIDTH,readSidebarLayout,saveSidebarLayout,toggleSidebarLayout,snapWidth}=require('../utils/sidebarLayout');

const Sidebar = ({ currentPage, onNavigate, onCollapsedChange, onWidthChange, trades, selectedAccounts, setSelectedAccounts, accountBrokers, accountMode, onAccountModeChange, replayAccounts, accountLoading }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [width,setWidth]=useState(()=>readSidebarLayout(localStorage).width);
  const expandedWidth=useRef(readSidebarLayout(localStorage).expandedWidth);
  const widthRef=useRef(width);
  const applyWidth=next=>{widthRef.current=next;setWidth(next);};
  const toggleCollapsed=()=>{
    const next=toggleSidebarLayout({width:widthRef.current,expandedWidth:expandedWidth.current});
    expandedWidth.current=next.expandedWidth;
    applyWidth(next.width);
    saveSidebarLayout(localStorage,next.width,next.expandedWidth);
  };
  const isDragging = useRef(false);
  const startX = useRef(0);
  const startWidth = useRef(0);

  const isCollapsed = width < COLLAPSE_THRESHOLD && !sidebarOpen;

  // Notify parent of collapsed state and width changes
  useEffect(() => {
    if (onCollapsedChange) onCollapsedChange(width < COLLAPSE_THRESHOLD);
    if (onWidthChange) onWidthChange(width < COLLAPSE_THRESHOLD ? MIN_WIDTH : width);
  }, [width, isCollapsed]);

  const handleMouseDown = useCallback((e) => {
    e.preventDefault();
    isDragging.current = true;
    startX.current = e.clientX;
    startWidth.current = widthRef.current;
    if(startWidth.current>=COLLAPSE_THRESHOLD)expandedWidth.current=startWidth.current;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, [width]);

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isDragging.current) return;
      const delta = e.clientX - startX.current;
      const newWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, startWidth.current + delta));
      applyWidth(newWidth);
    };

    const handleMouseUp = () => {
      if (!isDragging.current) return;
      isDragging.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      // Snap to collapsed or expanded
      const final=snapWidth(widthRef.current);
      if(final>=COLLAPSE_THRESHOLD)expandedWidth.current=final;
      applyWidth(final);
      saveSidebarLayout(localStorage,final,expandedWidth.current);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      if(isDragging.current){isDragging.current=false;document.body.style.cursor='';document.body.style.userSelect='';}
    };
  }, []);

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: Icons.Home },
    { id: 'trades', label: 'Trades', icon: Icons.List },
    { id: 'analytics', label: 'Analytics', icon: Icons.BarChart },
    { id: 'strategy', label: 'Strategy', icon: Icons.Target },
    { id: 'premarket', label: 'Pre-Market', icon: Icons.Sunrise },
  ];

  const secondaryNavItems = [
    { id: 'settings', label: 'Settings', icon: Icons.Settings },
  ];

  const handleNav = (id) => {
    onNavigate(id);
    setSidebarOpen(false);
  };

  const sidebarWidth = sidebarOpen ? Math.max(COLLAPSE_THRESHOLD,expandedWidth.current,width) : isCollapsed ? MIN_WIDTH : width;

  return (
    <>
      {/* Mobile hamburger */}
      <button
        className="fixed top-4 left-4 z-50 lg:hidden w-10 h-10 flex items-center justify-center rounded-lg bg-bg-surface border border-border text-text-primary"
        onClick={() => setSidebarOpen(!sidebarOpen)}
        aria-label="Toggle menu"
      >
        <Icons.Menu />
      </button>

      {/* Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <nav
        className={`fixed top-0 left-0 h-full bg-bg-page border-r border-border flex flex-col z-50 overflow-hidden lg:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}
        style={{ width: sidebarWidth, transition: isDragging.current ? 'none' : 'width 0.2s ease' }}
      >
        {/* Logo */}
        <div className={cn('px-3 pt-4 pb-3 border-b border-border flex items-center justify-between gap-1', isCollapsed && 'justify-center')}>
          <div className={cn('flex items-center gap-2.5 min-w-0 px-1', isCollapsed && 'px-0')}>
            <div
              className="w-8 h-8 flex-shrink-0 bg-accent rounded-md"
              style={{ WebkitMaskImage: 'url(/assets/img/logo.svg)', WebkitMaskSize: 'contain', maskImage: 'url(/assets/img/logo.svg)', maskSize: 'contain' }}
              role="img"
              aria-label="RR Metrics"
            />
            <span className={`text-text-primary font-semibold text-[15px] tracking-[3px] uppercase whitespace-nowrap truncate transition-opacity duration-200 ${isCollapsed ? 'hidden' : 'opacity-100'}`}>
              RR Metrics
            </span>
          </div>
          <button type="button" className="lg:hidden shrink-0 rounded-md p-1 text-text-secondary hover:bg-bg-surface" aria-label="Close menu" onClick={()=>setSidebarOpen(false)}><Icons.ChevronLeft className="w-5 h-5"/></button>
          {!isCollapsed&&<button type="button" className="hidden lg:flex shrink-0 items-center justify-center w-7 h-8 rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-surface" title="Collapse sidebar" aria-label="Collapse sidebar" aria-expanded="true" onClick={toggleCollapsed}><Icons.ChevronLeft className="w-5 h-5"/></button>}
        </div>
        {isCollapsed&&<button type="button" className="hidden lg:flex mx-auto mt-2 shrink-0 items-center justify-center w-10 h-8 rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-surface" title="Expand sidebar" aria-label="Expand sidebar" aria-expanded="false" onClick={toggleCollapsed}><Icons.ChevronRight className="w-5 h-5"/></button>}

        {/* Nav links */}
        <div className={cn("flex-1 min-h-0 overflow-y-auto py-4 px-3 flex flex-col",isCollapsed&&"px-2")}>
          <div className={cn('px-3 mb-3', isCollapsed && 'px-0')}>
            <AccountSwitcher
              trades={trades}
              selectedAccounts={selectedAccounts}
              setSelectedAccounts={setSelectedAccounts}
              collapsed={isCollapsed}
              accountBrokers={accountBrokers} accountMode={accountMode} onAccountModeChange={onAccountModeChange} replayAccounts={replayAccounts} loading={accountLoading}
            />
          </div>
          <div className="space-y-1">
            {navItems.map(item => {
              const Icon = item.icon;
              const isActive = currentPage === item.id;
              return (
                <a
                  key={item.id}
                  href="#"
                  title={isCollapsed ? item.label : undefined}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center px-3 py-2.5 rounded-lg text-sm font-medium transition-colors no-underline ${isCollapsed ? '!px-0 justify-center gap-0' : 'gap-3'} ${
                    isActive
                      ? 'bg-bg-surface text-accent border-l-2 border-accent'
                      : 'text-text-secondary hover:text-text-primary hover:bg-bg-surface'
                  }`}
                  onClick={(e) => { e.preventDefault(); handleNav(item.id); }}
                >
                  <Icon className="w-5 h-5 flex-shrink-0" />
                  <span className={`transition-opacity duration-200 whitespace-nowrap ${isCollapsed ? 'hidden' : 'opacity-100'}`}>
                    {item.label}
                  </span>
                </a>
              );
            })}
          </div>

          <div className="mt-4">
            <div className="border-t border-border mx-2 mb-2" />
            <div className="space-y-1">
              {secondaryNavItems.map(item => {
                const Icon = item.icon;
                const isActive = currentPage === item.id;
                return (
                  <a
                    key={item.id}
                    href="#"
                    title={isCollapsed ? item.label : undefined}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                    className={`flex items-center px-3 py-2.5 rounded-lg text-sm font-medium transition-colors no-underline ${isCollapsed ? '!px-0 justify-center gap-0' : 'gap-3'} ${
                      isActive
                        ? 'bg-bg-surface text-accent border-l-2 border-accent'
                        : 'text-text-secondary hover:text-text-primary hover:bg-bg-surface'
                    }`}
                    onClick={(e) => { e.preventDefault(); handleNav(item.id); }}
                  >
                    <Icon className="w-5 h-5 flex-shrink-0" />
                    <span className={`transition-opacity duration-200 whitespace-nowrap ${isCollapsed ? 'hidden' : 'opacity-100'}`}>
                      {item.label}
                    </span>
                  </a>
                );
              })}
            </div>
          </div>

          {/* Tools */}
          <div className="mt-4">
            <div className="border-t border-border mx-2 mb-2" />
            {!isCollapsed && (
              <div className="px-3 mb-1">
                <span className="text-text-muted text-[10px] font-semibold uppercase tracking-wider">Tools</span>
              </div>
            )}
            <div className="space-y-1">
              {[
                { id: 'backtesting', label: 'Virtual Trading', icon: Icons.FlaskConical },
              ].map(item => {
                const Icon = item.icon;
                const isActive = currentPage === item.id;
                return (
                  <a
                    key={item.id}
                    href="#"
                    title={isCollapsed ? item.label : undefined}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                    className={`flex items-center px-3 py-2.5 rounded-lg text-sm font-medium transition-colors no-underline ${isCollapsed ? '!px-0 justify-center gap-0' : 'gap-3'} ${
                      isActive
                        ? 'bg-bg-surface text-accent border-l-2 border-accent'
                        : 'text-text-secondary hover:text-text-primary hover:bg-bg-surface'
                    }`}
                    onClick={(e) => { e.preventDefault(); handleNav(item.id); }}
                  >
                    <Icon className="w-5 h-5 flex-shrink-0" />
                    <span className={`transition-opacity duration-200 whitespace-nowrap ${isCollapsed ? 'hidden' : 'opacity-100'}`}>
                      {item.label}
                    </span>
                  </a>
                );
              })}
            </div>
          </div>

        </div>

        {/* Drag handle */}
        <div
          className="absolute top-0 right-0 w-1.5 h-full cursor-col-resize hover:bg-accent/30 active:bg-accent/50 transition-colors hidden lg:block"
          onMouseDown={handleMouseDown}
        />
      </nav>
    </>
  );
};

module.exports = Sidebar;
