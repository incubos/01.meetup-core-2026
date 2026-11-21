	nop
	sub	x9, sp, #20, lsl #12            // =81920
	str	xzr, [x9]
	sub	sp, sp, #32
	stp	x29, x30, [sp, #16]
	ldr	w8, #112
	ldr	w9, [x28, #32]
	cmp	x8, x9
	b.ne	#80
	cmp	w1, #42
	b.eq	#36
	add	w10, w1, w1, lsl #1
	add	w0, w10, #1
	ldp	x29, x30, [sp, #16]
	add	sp, sp, #32
	ldr	x8, [x28, #40]
	cmp	sp, x8
	b.hi	#32
	ret
	mov	w29, w1
	mov	w1, #-187                       // =0xffffff45
	bl	#-4741332
	nop
	movk	xzr, #336
	movk	xzr, #0
	adr	x8, #-40
	str	x8, [x28, #1216]
