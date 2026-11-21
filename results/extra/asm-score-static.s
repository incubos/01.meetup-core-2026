	nop
	sub	x9, sp, #20, lsl #12            // =81920
	str	xzr, [x9]
	sub	sp, sp, #48
	stp	x29, x30, [sp, #32]
	ldr	w8, #148
	ldr	w9, [x28, #32]
	cmp	x8, x9
	b.ne	#116
	ldr	w10, [x1, #12]
	cbz	w10, #20
	cbz	w10, #44
	sub	w12, w10, #1
	cmp	w12, w10
	b.hs	#32
	mov	x0, xzr
	ldp	x29, x30, [sp, #32]
	add	sp, sp, #48
	ldr	x8, [x28, #40]
	cmp	sp, x8
	b.hi	#56
	ret
