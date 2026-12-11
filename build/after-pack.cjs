// Setter ikon og versjonsinfo på Lumen.exe uten Wine (bygg av Windows-versjon fra Linux/macOS).
const fs = require('fs');
const path = require('path');
exports.default = async (ctx) => {
  if (ctx.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit');
  const { NtExecutable, NtExecutableResource, Resource, Data } = ResEdit.default || ResEdit;
  const exe = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.exe`);
  const ex = NtExecutable.from(fs.readFileSync(exe));
  const rs = NtExecutableResource.from(ex);
  const ico = Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'icon.ico')));
  const groups = Resource.IconGroupEntry.fromEntries(rs.entries);
  const id = groups.length ? groups[0].id : 1, lang = groups.length ? groups[0].lang : 1033;
  Resource.IconGroupEntry.replaceIconsForResource(rs.entries, id, lang, ico.icons.map((i) => i.data));
  const v = ctx.packager.appInfo.version;
  const [vi] = Resource.VersionInfo.fromEntries(rs.entries);
  if (vi) {
    const parts = v.split(/[.-]/).map(Number).filter((n) => !isNaN(n)).concat([0, 0, 0, 0]).slice(0, 4);
    vi.setFileVersion(...parts, 1033); vi.setProductVersion(...parts, 1033);
    vi.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: 'Lumen', FileDescription: 'Lumen – projeksjonsmapping', CompanyName: 'Lumen', ProductVersion: v, FileVersion: v, OriginalFilename: 'Lumen.exe', InternalName: 'Lumen', LegalCopyright: 'Lumen' });
    vi.outputToResourceEntries(rs.entries);
  }
  rs.outputResource(ex);
  fs.writeFileSync(exe, Buffer.from(ex.generate()));
  console.log('  • ikon og versjonsinfo satt på', path.basename(exe));
};
