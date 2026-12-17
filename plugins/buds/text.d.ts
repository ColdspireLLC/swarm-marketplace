// Swarm's bundler loads a .txt as its text (docs/sdk.md).
declare module "*.txt" {
	const text: string;
	export default text;
}
