'use client';

import React, { forwardRef, useCallback, useLayoutEffect, useRef } from 'react';

export interface AutoResizeTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows'> {
  /** Nombre de lignes minimales affichées (le champ grandit ensuite selon le contenu). */
  rows?: number;
}

/**
 * Textarea qui grandit automatiquement avec son contenu : le texte saisi par
 * l'inspecteur reste toujours entièrement visible, sans barre de défilement
 * interne. La hauteur est recalculée à chaque changement de valeur et lorsque
 * la largeur disponible varie.
 */
export const AutoResizeTextarea = forwardRef<HTMLTextAreaElement, AutoResizeTextareaProps>(
  function AutoResizeTextarea(
    { value, defaultValue, rows = 2, className = '', style, onChange, onInput, ...props },
    forwardedRef,
  ) {
    const innerRef = useRef<HTMLTextAreaElement | null>(null);

    const setRefs = useCallback(
      (el: HTMLTextAreaElement | null) => {
        innerRef.current = el;
        if (typeof forwardedRef === 'function') forwardedRef(el);
        else if (forwardedRef) forwardedRef.current = el;
      },
      [forwardedRef],
    );

    const resize = useCallback(() => {
      const el = innerRef.current;
      if (!el) return;
      el.style.height = 'auto';
      // scrollHeight inclut le padding mais pas les bordures : en box-sizing
      // border-box, il faut ajouter l'épaisseur des bordures pour éviter que
      // les 1-2 dernières lignes soient rognées.
      const borderY = el.offsetHeight - el.clientHeight;
      // +1px de sécurité pour les arrondis sous-pixel (bordures 0.8px, line-height fractionnaire).
      el.style.height = `${el.scrollHeight + borderY + 1}px`;
    }, []);

    // Ajuste la hauteur quand la valeur change (saisie, chargement, reset).
    useLayoutEffect(() => {
      resize();
    }, [value, defaultValue, resize]);

    // Ajuste la hauteur quand la largeur du conteneur change (responsive, sidebar).
    useLayoutEffect(() => {
      const parent = innerRef.current?.parentElement;
      if (!parent || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => resize());
      observer.observe(parent);
      return () => observer.disconnect();
    }, [resize]);

    return (
      <textarea
        {...props}
        ref={setRefs}
        rows={rows}
        value={value}
        defaultValue={defaultValue}
        onChange={(e) => {
          onChange?.(e);
          resize();
        }}
        onInput={(e) => {
          onInput?.(e);
          resize();
        }}
        className={`resize-none overflow-hidden ${className}`}
        style={{ minHeight: 0, ...style }}
      />
    );
  },
);
