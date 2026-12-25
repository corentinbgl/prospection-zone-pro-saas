import { Injectable, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { TitleStrategy, type RouterStateSnapshot } from '@angular/router';

@Injectable()
export class SiteTitleStrategy extends TitleStrategy {
  private readonly meta = inject(Meta);
  private readonly documentTitle = inject(Title);
  override updateTitle(snapshot: RouterStateSnapshot): void {
    const title = this.buildTitle(snapshot) ?? 'Prospection Zone Pro';
    this.documentTitle.setTitle(
      title === 'Prospection Zone Pro' ? title : `${title} | Prospection Zone Pro`,
    );
    let route = snapshot.root;
    let description =
      'Prospection Zone Pro, plateforme de prospection commerciale B2B en développement.';
    let index = true;
    while (true) {
      const data = route.data;
      if (typeof data['description'] === 'string') description = data['description'];
      if (data['noindex'] === true) index = false;
      if (!route.firstChild) break;
      route = route.firstChild;
    }
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ name: 'robots', content: index ? 'index, follow' : 'noindex, nofollow' });
  }
}
