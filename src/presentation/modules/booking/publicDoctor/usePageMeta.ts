import { useEffect } from 'react';
import { cleanText, pageUrl, realSpecialization, type PublicDoctor } from './publicDoctor';

/** Title, link preview and search engine data. Says "verified" only when Vizito has verified the registration. */
export function usePageMeta(doc: PublicDoctor, name: string, photo: string) {
  useEffect(() => {
    const { doctor, clinics, reviews } = doc;
    const clinic = clinics[0];
    const spec = realSpecialization(doctor.specialization);
    const description = cleanText(doctor.short_bio)
      || `${name}${spec ? `, ${spec}` : ''}${clinic?.city ? ` in ${clinic.city}` : ''}. See clinic hours, fees and open times, and book on Vizito.`;
    const oldTitle = document.title;
    document.title = `${name}${spec ? `, ${spec}` : ''}${clinic?.city ? ` in ${clinic.city}` : ''} | Vizito`;

    const undo: (() => void)[] = [];
    const setMeta = (attribute: string, key: string, content: string) => {
      const existing = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
      const element = existing ?? document.createElement('meta');
      const previous = element.content;
      element.setAttribute(attribute, key);
      element.content = content;
      if (!existing) document.head.append(element);
      undo.push(() => { if (existing) existing.content = previous; else element.remove(); });
    };
    const url = pageUrl();
    const oldCanonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const canonical = oldCanonical ?? document.createElement('link');
    const oldHref = canonical.href;
    canonical.rel = 'canonical';
    canonical.href = url;
    if (!oldCanonical) document.head.append(canonical);
    undo.push(() => { if (oldCanonical) oldCanonical.href = oldHref; else canonical.remove(); });

    const image = photo ? new URL(photo, window.location.origin).href : '';
    setMeta('name', 'description', description);
    setMeta('property', 'og:type', 'profile');
    setMeta('property', 'og:title', document.title);
    setMeta('property', 'og:description', description);
    setMeta('property', 'og:url', url);
    setMeta('name', 'twitter:card', image ? 'summary_large_image' : 'summary');
    setMeta('name', 'twitter:title', document.title);
    setMeta('name', 'twitter:description', description);
    if (image) {
      setMeta('property', 'og:image', image);
      setMeta('name', 'twitter:image', image);
    }

    const schema = document.createElement('script');
    schema.type = 'application/ld+json';
    schema.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Physician',
      name,
      url,
      description,
      image: image || undefined,
      medicalSpecialty: spec || undefined,
      knowsAbout: spec || undefined,
      hasCredential: cleanText(doctor.qualification) || undefined,
      telephone: clinic?.phone || undefined,
      address: clinic?.address
        ? { '@type': 'PostalAddress', streetAddress: clinic.street || undefined, addressLocality: clinic.city || undefined, addressRegion: clinic.state || undefined, postalCode: clinic.pincode || undefined }
        : undefined,
      geo: clinic?.lat != null && clinic.lng != null ? { '@type': 'GeoCoordinates', latitude: clinic.lat, longitude: clinic.lng } : undefined,
      aggregateRating: reviews.count > 0 && reviews.average != null
        ? { '@type': 'AggregateRating', ratingValue: Number(reviews.average.toFixed(1)), reviewCount: reviews.count }
        : undefined,
    }).replace(/</g, '\\u003c');
    document.head.append(schema);
    return () => {
      document.title = oldTitle;
      undo.forEach((fn) => fn());
      schema.remove();
    };
  }, [doc, name, photo]);
}
