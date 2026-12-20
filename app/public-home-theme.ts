/** First paint and client button share one key, separate from the operational panel. */
export const HOME_THEME_KEY = 'mobiliza:institutional-theme';
export const HOME_THEME_INIT = "document.documentElement.dataset.theme='light';" +
  "try{var root=document.currentScript.parentElement;" +
  "if(localStorage.getItem(" + JSON.stringify(HOME_THEME_KEY) + ")==='dark')root.dataset.homeTheme='dark';}catch{}";
