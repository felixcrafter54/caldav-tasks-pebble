#
# This file is the default set of rules to compile a Pebble application.
#
# Feel free to customize this to your needs.
#
import os.path
import re

top = '.'
out = 'build'


def plugin_buendeln(ctx):
    """
    Fasst src/plugin/*.js zu plugin.js zusammen. Das SDK kopiert das Plugin-Skript unverändert in
    die pbw und löst dort kein require() auf. Unterstützt nur require('./name') im selben Ordner.
    """
    wurzel = ctx.path.abspath()
    ordner = os.path.join(wurzel, 'src', 'plugin')
    dateien = sorted(d for d in os.listdir(ordner) if d.endswith('.js'))
    teile = ['// Erzeugt von wscript aus src/plugin/. Nicht von Hand ändern.\n(function () {\n'
             'var module_ = {}, geladen = {};\n'
             'function lade(name) {\n'
             '  if (!geladen[name]) {\n'
             '    var m = geladen[name] = { exports: {} };\n'
             '    module_[name](m, m.exports, lade);\n'
             '  }\n'
             '  return geladen[name].exports;\n'
             '}\n']
    for datei in dateien:
        with open(os.path.join(ordner, datei), encoding='utf-8') as f:
            quelle = f.read()
        for ziel in re.findall(r"require\('([^']+)'\)", quelle):
            if not ziel.startswith('./') or ziel[2:] + '.js' not in dateien:
                ctx.fatal('src/plugin/%s: require(%r) gibt es nicht' % (datei, ziel))
        teile.append("module_['./%s'] = function (module, exports, require) {\n%s\n};\n" % (datei[:-3], quelle))
    teile.append("lade('./index');\n})();\n")
    with open(os.path.join(wurzel, 'plugin.js'), 'w', encoding='utf-8') as f:
        f.write(''.join(teile))


def options(ctx):
    ctx.load('pebble_sdk')


def configure(ctx):
    """
    This method is used to configure your build. ctx.load(`pebble_sdk`) automatically configures
    a build for each valid platform in `targetPlatforms`. Platform-specific configuration: add your
    change after calling ctx.load('pebble_sdk') and make sure to set the correct environment first.
    Universal configuration: add your change prior to calling ctx.load('pebble_sdk').
    """
    plugin_buendeln(ctx)
    ctx.load('pebble_sdk')


def build(ctx):
    plugin_buendeln(ctx)
    ctx.load('pebble_sdk')

    build_worker = os.path.exists('worker_src')
    binaries = []

    cached_env = ctx.env
    for platform in ctx.env.TARGET_PLATFORMS:
        ctx.env = ctx.all_envs[platform]
        ctx.set_group(ctx.env.PLATFORM_NAME)
        app_elf = '{}/pebble-app.elf'.format(ctx.env.BUILD_DIR)
        ctx.pbl_build(source=ctx.path.ant_glob('src/c/**/*.c'), target=app_elf, bin_type='app')

        if build_worker:
            worker_elf = '{}/pebble-worker.elf'.format(ctx.env.BUILD_DIR)
            binaries.append({'platform': platform, 'app_elf': app_elf, 'worker_elf': worker_elf})
            ctx.pbl_build(source=ctx.path.ant_glob('worker_src/c/**/*.c'),
                          target=worker_elf,
                          bin_type='worker')
        else:
            binaries.append({'platform': platform, 'app_elf': app_elf})
    ctx.env = cached_env

    ctx.set_group('bundle')
    ctx.pbl_bundle(binaries=binaries,
                   js=ctx.path.ant_glob(['src/pkjs/**/*.js',
                                         'src/pkjs/**/*.json',
                                         'src/common/**/*.js']),
                   js_entry_file='src/pkjs/index.js')
