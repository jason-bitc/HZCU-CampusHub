Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    name: { type: String, value: 'document' },
    size: { type: Number, value: 32 }
  },
  data: { src: '' },
  observers: {
    name(name) {
      const allowed = ['search', 'filter', 'close', 'chevron-left', 'chevron-right', 'chevron-down', 'refresh', 'document', 'alert', 'lock', 'image', 'link', 'home', 'favorite', 'create', 'pen', 'arrow-up', 'user', 'like', 'coin', 'star', 'comment', 'list', 'check', 'bell', 'eye', 'eye-off'];
      const safeName = allowed.indexOf(name) >= 0 ? name : 'document';
      this.setData({ src: `/assets/icons/${safeName}.svg` });
    }
  }
});
