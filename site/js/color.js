/* 고른 색상 테마를 화면이 그려지기 전에 적용(깜빡임 방지). 고른 적이 없으면 기본 로즈 핑크. 색은 상단 메뉴의 색 동그라미에서 바꿉니다. */
(function(){try{var t=localStorage.getItem('bq-theme');if(!t||!/^(rose|sky|mint|lavender)$/.test(t)){t='rose';localStorage.setItem('bq-theme',t)}
document.documentElement.setAttribute('data-color',t);var M={rose:'#fdf9f8',sky:'#f8fafc',mint:'#f8fbf8',lavender:'#faf9fc'};var m=document.querySelector('meta[name=theme-color]');if(m&&!(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches))m.content=M[t]}catch(e){document.documentElement.setAttribute('data-color','rose')}})();
