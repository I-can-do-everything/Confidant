/*
  The analyzer used to live at "/" and now lives at "/app/". Links shared
  before the move may carry app state in the query string or the hash
  (for example "/#transactions" or "/?demo"). Those are forwarded to the app
  with the query and hash intact, before the landing page paints.
  Plain landing anchors and campaign tags (utm_*, ref, fbclid, gclid) stay here.
*/
(function () {
  var l = window.location;
  var landingAnchors = /^#(main|notices|steps|how-it-works|method|privacy|author|top)?$/;
  var ignored = /^(utm_.*|ref|fbclid|gclid)$/;
  var appQuery = false;
  if (l.search.length > 1) {
    var parts = l.search.slice(1).split('&');
    for (var i = 0; i < parts.length; i++) {
      var key = parts[i].split('=')[0] || '';
      try {
        key = decodeURIComponent(key);
      } catch (e) {
        /* malformed escape: compare the raw key */
      }
      if (key && !ignored.test(key)) appQuery = true;
    }
  }
  if (appQuery || (l.hash && !landingAnchors.test(l.hash))) {
    l.replace('/app/' + l.search + l.hash);
  }
})();
