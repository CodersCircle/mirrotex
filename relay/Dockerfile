FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm i --omit=dev --ignore-scripts ws@8
COPY server.js ./
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
