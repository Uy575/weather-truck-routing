const path = require('path');
const webpack = require('webpack');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MinimizerPlugin = require('minimizer-webpack-plugin');

const API_PROXY_TARGET = process.env.API_PROXY_TARGET || 'http://127.0.0.1:8010';

module.exports = (_env, argv) => {
  const production = argv.mode === 'production';
  return {
    entry: './src/index.tsx',
    output: {
      path: path.resolve(__dirname, 'dist'),
      filename: production ? 'assets/[name].[contenthash:8].js' : 'assets/[name].js',
      publicPath: '/',
      clean: true,
    },
    resolve: { extensions: ['.tsx', '.ts', '.js'] },
    devtool: production ? 'source-map' : 'eval-cheap-module-source-map',
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          exclude: /node_modules/,
          // Type errors are caught by `npm run typecheck`; skipping them here keeps rebuilds fast.
          use: { loader: 'ts-loader', options: { transpileOnly: true } },
        },
        { test: /\.css$/, use: ['style-loader', 'css-loader'] },
      ],
    },
    plugins: [
      new HtmlWebpackPlugin({ template: 'public/index.html' }),
      new webpack.DefinePlugin({
        // Empty in development: requests go to /api and the dev server proxies them.
        'process.env.API_BASE_URL': JSON.stringify(process.env.API_BASE_URL || ''),
      }),
    ],
    optimization: {
      // Minify with Terser, stated explicitly. webpack 5.114 switched its default to
      // a new built-in minifier, and that one produced a bundle in which React never
      // rendered (blank page, no error). Terser's output of the same code works.
      minimizer: [
        new MinimizerPlugin({
          minify: {
            implementation: MinimizerPlugin.terserMinify,
            options: { compress: { passes: 2 } },
          },
        }),
      ],
    },
    performance: { hints: false },
    devServer: {
      host: '127.0.0.1',
      port: Number(process.env.PORT) || 3010,
      historyApiFallback: true,
      hot: true,
      client: { overlay: { errors: true, warnings: false } },
      proxy: [{ context: ['/api'], target: API_PROXY_TARGET }],
    },
  };
};
