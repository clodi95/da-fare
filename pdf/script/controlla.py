# Riapre con pdfium e qpdf i PDF scritti dalle prove (build/prove) e verifica ciò che si vede e ciò che non deve restare.
import sys, pathlib, pikepdf, pypdfium2 as pdfium
d = pathlib.Path(sys.argv[1])
def red(pg):  # centro del quadrato rosso, in frazioni della pagina disegnata
    im = pg.render(scale=1).to_pil().convert('RGB'); px = im.load()
    pts = [(x, y) for x in range(0, im.width, 2) for y in range(0, im.height, 2) if px[x, y][0] > 200 and px[x, y][1] < 60]
    return im.size, (round(sum(p[0] for p in pts) / len(pts) / im.width, 2), round(sum(p[1] for p in pts) / len(pts) / im.height, 2)) if pts else None
for n in ('girato', 'tolte', 'testo', 'aperto', 'annotato', 'cambiato', 'spoglio'):
    with pikepdf.open(d / f'{n}.pdf') as p:
        bad = p.check_pdf_syntax() if hasattr(p, 'check_pdf_syntax') else p.check()
        assert not bad, (n, bad)
with pikepdf.open(d / 'tolte.pdf') as p:
    everything = b''.join((o.read_bytes() + o.unparse(resolved=True) if isinstance(o, pikepdf.Stream) else o.unparse(resolved=True)) for o in p.objects)
    for k in (2, 4, 6): assert f'SEGRETO{k}'.encode() not in everything, k
    assert b'valore2' not in everything and b'campo2' not in everything and b'Capitolo 2' in everything
    with p.open_outline() as o: print('segnalibri', [(i.title, [c.title for c in i.children]) for i in o.root])
src, got, txt = (pdfium.PdfDocument(x) for x in (sys.argv[2], d / 'girato.pdf', d / 'testo.pdf'))
for i in range(6):
    a, b = src[5 - i], got[i]
    w, h = a.get_size(); W, H = b.get_size()
    assert abs(W - h * .7) < 1.5 and abs(H - w * .6) < 1.5, (i, (w, h), (W, H))  # ritagliata, poi girata di 90
    # il contenuto: la pagina originale ritagliata e girata con PIL dev'essere la stessa immagine
    A = a.render(scale=1).to_pil().convert('L'); A = A.crop((round(.1 * A.width), round(.2 * A.height), round(.7 * A.width), round(.9 * A.height))).rotate(-90, expand=True)
    B = b.render(scale=1).to_pil().convert('L').resize(A.size)
    from PIL import ImageChops, ImageStat, ImageFilter
    diff = ImageStat.Stat(ImageChops.difference(A.filter(ImageFilter.GaussianBlur(2)), B.filter(ImageFilter.GaussianBlur(2)))).mean[0]
    assert diff < 2, (i, diff)
    t = txt[i]; tp = t.get_textpage(); s = tp.search('Łódź'); hit = s.get_next(); assert hit, i
    x0, y0, x1, y1 = tp.get_charbox(hit[0]); pw, ph = t.get_size()
    print('pagina', i + 1, 'diff', round(diff, 2), 'testo', tp.get_text_range().split('\r\n')[-1][:20], [round(v) for v in (x0, y0, x1, y1)], 'rot', t.get_rotation())
    assert ImageChops.difference(src[i].render(scale=1).to_pil().convert('L'), t.render(scale=1).to_pil().convert('L')).getbbox() is None, 'il testo nascosto si vede'
# annotazioni: quelle del formato, con il loro disegno; l'evidenziatore lascia leggere il testo sotto
def near(im, c): return sum(1 for q in zip(*[iter(im.tobytes())] * 3) if max(abs(q[i] - c[i]) for i in range(3)) < 40)
with pikepdf.open(d / 'annotato.pdf') as p:
    for g in p.pages:
        assert [str(a.Subtype) for a in list(g.Annots)[-4:]] == ['/Highlight', '/Underline', '/StrikeOut', '/FreeText'] and all('/N' in a.AP for a in list(g.Annots)[-4:])
        assert str(g.Annots[-1].Contents) == 'Però è così\nŁódź Привет'
full, bare = pdfium.PdfDocument(d / 'annotato.pdf'), pdfium.PdfDocument(d / 'spoglio.pdf')
for i in range(6):
    a, b = (x[i].render(scale=1).to_pil().convert('RGB') for x in (full, bare))
    assert near(a, (255, 227, 77)) > 500 and near(b, (255, 227, 77)) == 0, i
    assert near(a, (0, 0, 0)) > near(b, (0, 0, 0)) * .6, ('testo coperto', i)
    assert near(a, (43, 75, 214)) > 80 and near(a, (255, 243, 176)) > 500, i
print('ok')
