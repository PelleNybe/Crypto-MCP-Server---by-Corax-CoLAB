import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:4000',
      '/healthz': 'http://127.0.0.1:4000',
      '/readyz': 'http://127.0.0.1:4000',
      '/socket.io': {
        target: 'http://127.0.0.1:4000',
        ws: true
      }
    }
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-plotly',
              test: /node_modules[\\/]plotly\.js-basic-dist/
            },
            {
              name: 'vendor-three',
              test: /node_modules[\\/](three|@react-three|three-stdlib|three-mesh-bvh|troika-three-text)/
            },
            {
              name: 'vendor-graph',
              test: /node_modules[\\/](react-force-graph-3d|3d-force-graph|d3-|ngraph\.)/
            },
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/
            },
            {
              name: 'vendor-socket',
              test: /node_modules[\\/](socket\.io-client|engine\.io-client)/
            }
          ]
        }
      }
    }
  }
})
