const fs = require("fs");
const path = require("path");
const webpack = require("webpack");
const {EsbuildPlugin} = require("esbuild-loader");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const CopyPlugin = require("copy-webpack-plugin");
const ZipPlugin = require("zip-webpack-plugin");

module.exports = (_env, argv) => {
    const production = argv.mode === "production";
    const plugins = [new MiniCssExtractPlugin({filename: production ? "dist/index.css" : "index.css"})];

    if (production) {
        plugins.push(new webpack.BannerPlugin({banner: () => fs.readFileSync("LICENSE", "utf8")}));
        plugins.push(new CopyPlugin({patterns: [
            {from: "preview.webp", to: "dist/"},
            {from: "icon.png", to: "dist/"},
            {from: "README*.md", to: "dist/"},
            {from: "assets/donate", to: "dist/assets/donate"},
            {from: "plugin.json", to: "dist/"},
            {from: "node_modules/harfbuzzjs/LICENSE", to: "dist/licenses/harfbuzzjs.txt"},
            {from: "node_modules/woff2-encoder/LICENSE", to: "dist/licenses/woff2-encoder.txt"},
            {from: "src/i18n", to: "dist/i18n"}
        ]}));
        plugins.push(new ZipPlugin({
            filename: "package.zip",
            include: [/dist/],
            pathMapper: (assetPath) => assetPath.replace("dist/", "")
        }));
    } else {
        plugins.push(new CopyPlugin({patterns: [{from: "src/i18n", to: "i18n"}]}));
    }

    return {
        mode: argv.mode || "development",
        watch: !production,
        devtool: production ? false : "eval-source-map",
        entry: {
            [production ? "dist/index" : "index"]: {import: "./src/index.ts", library: {type: "commonjs2"}},
            [production ? "dist/preview-worker" : "preview-worker"]: "./src/preview-worker.ts",
        },
        output: {filename: "[name].js", path: __dirname},
        externals: {siyuan: "commonjs siyuan"},
        resolve: {extensions: [".ts", ".scss", ".js", ".json"]},
        module: {rules: [
            {test: /harfbuzz-subset\.wasm$/, type: "asset/bytes"},
            {test: /\.ts$/, include: path.resolve(__dirname, "src"), use: {loader: "esbuild-loader", options: {target: "es2022"}}},
            {test: /\.scss$/, include: path.resolve(__dirname, "src"), use: [MiniCssExtractPlugin.loader, "css-loader", "sass-loader"]}
        ]},
        optimization: {minimize: production, minimizer: [new EsbuildPlugin()]},
        plugins
    };
};
