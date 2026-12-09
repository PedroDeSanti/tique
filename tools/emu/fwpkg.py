"""fwpkg.py: read components of a Fit3 FWD firmware package (format from fit3-toolkit src/firmware/fwx.py, Apache-2.0)."""
import io, struct, zipfile

MAIN = "/user/ota/app/best1502x_b319_user.bin"


def component(pkg_path, name):
    b = open(pkg_path, "rb").read(); u32 = lambda d, o: struct.unpack_from("<I", d, o)[0]
    assert u32(b, 0) == 0x7e5a5a60, "not an FWD package"
    pk = b[u32(b, 84):u32(b, 84) + u32(b, 88)]
    for i in range(pk[70]):
        o = 80 + i * 128; st, sz = u32(pk, o + 4), u32(pk, o + 8)
        if pk[o + 12:o + 128].split(b"\0")[0].decode() == name:
            z = zipfile.ZipFile(io.BytesIO(pk[st:st + sz])); return z.read(z.namelist()[0])
    raise KeyError(name)
