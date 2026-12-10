export class Router {
  constructor() {
    this._routes = [];
  }

  add(method, pattern, handler) {
    const paramNames = [];
    const regexBody = pattern.replace(/<([a-zA-Z_][a-zA-Z0-9_]*)>/g, (_, name) => {
      paramNames.push(name);
      return "([^/]+)";
    });
    this._routes.push({
      method: method.toUpperCase(),
      regex: new RegExp(`^${regexBody}$`),
      paramNames,
      handler,
    });
  }

  resolve(method, pathname) {
    const upper = method.toUpperCase();
    for (const route of this._routes) {
      if (route.method !== upper) continue;
      const match = route.regex.exec(pathname);
      if (match) {
        const params = {};
        for (let i = 0; i < route.paramNames.length; i++) {
          params[route.paramNames[i]] = decodeURIComponent(match[i + 1]);
        }
        return [route.handler, params];
      }
    }
    return null;
  }
}
